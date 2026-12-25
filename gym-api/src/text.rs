// Every sentence the API says to people, in text/<language>.json: errors, emails and notifications.
// t("group.name") gives one, in the language of the request (the app's X-Language header). To add a
// language: add its file and its line in FILES, and the same in the website (gym-web/src/text.js)
use std::{collections::HashMap, fmt::Display, sync::LazyLock};

use axum::{extract::Request, middleware::Next, response::Response};
use tiberius::Row;

type Groups = HashMap<String, HashMap<String, String>>;

// English first: it stands in for a language that lacks a sentence (the ones only admins see)
const FILES: [(&str, &str); 10] = [
    ("en", include_str!("../text/en.json")),
    ("mi", include_str!("../text/mi.json")),
    ("es", include_str!("../text/es.json")),
    ("fr", include_str!("../text/fr.json")),
    ("de", include_str!("../text/de.json")),
    ("pt", include_str!("../text/pt.json")),
    ("zh", include_str!("../text/zh.json")),
    ("ja", include_str!("../text/ja.json")),
    ("hi", include_str!("../text/hi.json")),
    ("ar", include_str!("../text/ar.json")),
];

static TEXTS: LazyLock<Vec<Groups>> = LazyLock::new(|| {
    FILES
        .iter()
        .map(|(code, json)| {
            serde_json::from_str(json).unwrap_or_else(|e| panic!("text/{code}.json: {e}"))
        })
        .collect()
});

// Which of FILES
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Language(usize);

pub const ENGLISH: Language = Language(0);

impl Language {
    pub fn from_code(code: &str) -> Option<Self> {
        FILES.iter().position(|(c, _)| *c == code).map(Self)
    }

    // The one saved on a member's account, for what's sent to them: None when they never picked one
    pub fn saved(row: &Row) -> Option<Self> {
        row.get::<&str, _>("Language").and_then(Self::from_code)
    }
}

tokio::task_local! {
    static NOW: Language;
}

pub fn now() -> Language {
    NOW.try_with(|l| *l).unwrap_or(ENGLISH)
}

// Answers each request in the language its app is in
pub async fn speak_theirs(req: Request, next: Next) -> Response {
    let asked = req
        .headers()
        .get("X-Language")
        .and_then(|v| v.to_str().ok());
    let language = asked.and_then(Language::from_code).unwrap_or(ENGLISH);
    NOW.scope(language, next.run(req)).await
}

// Runs `say` in the language of whoever it's for, when that isn't who sent the request. None: English
pub fn speaking<T>(language: Option<Language>, say: impl FnOnce() -> T) -> T {
    NOW.sync_scope(language.unwrap_or(ENGLISH), say)
}

// speaking(), for work that waits on the database
pub async fn speaking_during<F: Future>(language: Option<Language>, work: F) -> F::Output {
    NOW.scope(language.unwrap_or(ENGLISH), work).await
}

// The sentence called `key`, "group.name"
pub fn t(key: &'static str) -> &'static str {
    let (group, name) = key.split_once('.').unwrap_or_default();
    let find = |l: Language| TEXTS[l.0].get(group)?.get(name);
    find(now())
        .or_else(|| find(ENGLISH))
        .map_or(key, String::as_str)
}

// t(), with each {name} in it filled in. In one pass, so a value with "{…}" in it stays as typed
pub fn fill(key: &'static str, values: &[(&str, &dyn Display)]) -> String {
    let mut text = t(key);
    let mut out = String::new();
    while let Some((before, rest)) = text.split_once('{') {
        let (name, after) = rest.split_once('}').unwrap_or((rest, ""));
        out += before;
        if let Some((_, value)) = values.iter().find(|(n, _)| *n == name) {
            out += &value.to_string();
        }
        text = after;
    }
    out + text
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;

    // Only admins and the owner see these, or an app with a bug in it
    const ENGLISH_ONLY: [&str; 5] = ["app", "admin", "discounts", "notices", "owner"];

    fn blanks(text: &str) -> BTreeSet<&str> {
        text.split('{')
            .skip(1)
            .filter_map(|s| s.split_once('}'))
            .map(|(name, _)| name)
            .collect()
    }

    fn names(groups: &Groups) -> BTreeSet<String> {
        groups
            .iter()
            .filter(|(group, _)| !ENGLISH_ONLY.contains(&group.as_str()))
            .flat_map(|(group, texts)| texts.keys().map(move |name| format!("{group}.{name}")))
            .collect()
    }

    #[test]
    fn every_language_says_everything_english_does() {
        let english = &TEXTS[0];
        for ((code, _), texts) in FILES.iter().zip(TEXTS.iter()).skip(1) {
            assert_eq!(names(texts), names(english), "{code}");
            for (group, texts) in texts {
                for (name, text) in texts {
                    assert!(!text.trim().is_empty(), "{code} {group}.{name}");
                    assert_eq!(
                        blanks(text),
                        blanks(&english[group][name]),
                        "{code} {group}.{name}"
                    );
                }
            }
        }
    }

    // A key that's in no file would be shown to the member as it is
    #[test]
    fn every_key_in_the_code_has_its_sentence() {
        let mut used = BTreeSet::new();
        for file in std::fs::read_dir("src").unwrap() {
            let Ok(source) = std::fs::read_to_string(file.unwrap().path()) else {
                continue; // a folder
            };
            for word in source.split('"').skip(1) {
                let Some((group, name)) = word.split_once('.') else {
                    continue;
                };
                let plain = |s: &str| s.chars().all(|c| c.is_ascii_alphanumeric());
                if plain(name) && TEXTS[0].contains_key(group) {
                    assert!(TEXTS[0][group].contains_key(name), "{word}");
                    used.insert(word.to_string());
                }
            }
        }
        let unused: Vec<_> = TEXTS[0]
            .iter()
            .flat_map(|(group, texts)| texts.keys().map(move |name| format!("{group}.{name}")))
            .filter(|key| !used.contains(key))
            .collect();
        assert!(unused.is_empty(), "nothing says these: {unused:?}");
    }

    #[test]
    fn a_sentence_comes_in_the_language_asked_for() {
        assert_eq!(t("account.badEmail"), "Invalid email address.");
        let german = Language::from_code("de");
        assert!(german.is_some());
        assert_ne!(
            speaking(german, || t("account.badEmail")),
            t("account.badEmail")
        );
        assert_eq!(
            speaking(german, || t("admin.notFound")),
            "User not found.",
            "English where a language has none"
        );
        assert_eq!(Language::from_code("xx"), None);
    }

    #[test]
    fn values_go_in_as_typed() {
        assert_eq!(
            fill("push.messages", &[("n", &3), ("from", &"{n} Sam")]),
            "3 new messages from {n} Sam"
        );
    }
}
