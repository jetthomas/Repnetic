use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct Credentials {
    pub email: String,
    pub password: String,
    // "Stay logged in"; old requests without the field still work
    #[serde(default)]
    pub remember: bool,
    // The captcha's token (captcha.rs) on login and reactivate; absent from apps built before it
    #[serde(default)]
    pub captcha: Option<String>,
}

// The date of birth asked once of a member who joined without giving one
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BirthDateAnswer {
    pub birth_date: NaiveDate,
}

// PUT /account/language: one of FILES in text.rs
#[derive(Deserialize)]
pub struct LanguageChoice {
    pub language: String,
}

// PUT /account/marketing: marketing emails on or off
#[derive(Deserialize)]
pub struct MarketingChoice {
    pub on: bool,
}

// POST /unsubscribe: the address the marketing emails go to
#[derive(Deserialize)]
pub struct Unsubscribe {
    pub email: String,
}

// GET /admin/marketing: who may be sent marketing emails, and who mustn't be, newest first
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketingList {
    pub opted_in: Vec<MarketingAddress>,
    pub opted_out: Vec<MarketingAddress>,
}

#[derive(Serialize)]
pub struct MarketingAddress {
    pub email: String,
    pub at: DateTime<Utc>,
}

// The privacy policy a member read to its end and accepted: its Last updated date
#[derive(Deserialize)]
pub struct PrivacyAcceptance {
    pub version: NaiveDate,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewAvatar {
    pub image: String, // base64 of a JPEG, no "data:" prefix
}

#[derive(Deserialize)]
pub struct SupportMessage {
    pub message: String,
}

#[derive(Deserialize)]
pub struct ResetRequest {
    pub token: String,
    pub password: String,
    // Self-service links on a 2FA account need the current code too
    pub code: Option<String>,
}

#[derive(Deserialize)]
pub struct RangeQuery {
    pub from: NaiveDate,
    pub to: NaiveDate,
}

// A discount code an admin makes (discounts.rs). code: empty or missing = Stripe makes one up;
// months only with "repeating"; expires_at: the end of the last day, as Unix seconds
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewDiscount {
    #[serde(default)]
    pub code: String,
    pub percent_off: u32,
    pub duration: String,
    pub months: Option<u32>,
    pub max_uses: Option<u32>,
    pub expires_at: Option<i64>,
}

// A discount code as Stripe has it. percent_off is None for one made in the Dashboard for an amount
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscountCode {
    pub id: String,
    pub code: String,
    pub active: bool,
    pub percent_off: Option<f64>,
    pub duration: String,
    pub months: Option<i64>,
    pub uses: i64,
    pub max_uses: Option<i64>,
    pub expires_at: Option<i64>,
}

#[derive(Serialize)]
pub struct RedirectUrl {
    pub url: String,
}
// The Plus price: amount in cents, a lower-case currency code, and every interval_count intervals
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlusPrice {
    pub amount: i64,
    pub currency: String,
    pub interval: String,
    pub interval_count: i64,
    // The other way to pay for Plus, when there is one (STRIPE_YEARLY_PRICE_ID)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub yearly: Option<Box<PlusPrice>>,
}
// POST /billing/checkout. No body (an app from before yearly) = monthly
#[derive(Deserialize)]
pub struct CheckoutChoice {
    pub yearly: bool,
}
#[derive(Serialize)]
pub struct MuscleSets {
    pub muscle: String,
    pub sets: f64,
}

#[derive(Deserialize)]
pub struct ForgotRequest {
    pub email: String,
    // The captcha's token (captcha.rs); absent from apps built before it
    #[serde(default)]
    pub captcha: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewUser {
    pub first_name: String,
    pub last_name: String,
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub captcha: Option<String>,
    // For the calorie target; saved to the member's health profile
    pub birth_date: NaiveDate,
    // The marketing emails box, ticked; absent from apps built before it
    #[serde(default)]
    pub marketing: bool,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LoginResponse {
    pub access_token: Option<String>,
    pub is_admin: bool,
    pub challenge: Option<String>,
    // So the frontend knows whether to offer "Turn on two-factor" after a page refresh
    pub two_factor: bool,
    // The previous sign-in and wrong passwords since; only set on a fresh sign-in
    pub last_login: Option<DateTime<Utc>>,
    pub failed_since: i32,
}

#[derive(Serialize)]
pub struct TotpSetup {
    pub qr: String,     // a PNG image, base64-encoded
    pub secret: String, // the same secret as text, for people who can't scan
}

#[derive(Deserialize)]
pub struct TokenRequest {
    pub token: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryCodes {
    pub codes: Vec<String>,
    // Turning 2FA on ends every session, so this one gets a new token to keep the codes on screen
    pub access_token: String,
}

#[derive(Deserialize)]
pub struct PasswordChange {
    pub current: String,
    pub new: String,
}

#[derive(Deserialize)]
pub struct DisableRequest {
    pub password: String,
    pub code: String,
}

#[derive(Deserialize)]
pub struct PasswordOnly {
    pub password: String,
}

// Proof it's really the member, before deactivating or deleting: their password, or for a member
// who has none, a fresh Apple or Google sign-in. Old requests send only the password
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Confirmation {
    #[serde(default)]
    pub password: String,
    pub provider: Option<String>,
    pub id_token: Option<String>,
}

// PUT /account/name
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NameChange {
    pub first_name: String,
    pub last_name: String,
}

// POST /account/email: the new address, and proof it's the member, as for deleting
#[derive(Deserialize)]
pub struct EmailChangeRequest {
    pub email: String,
    #[serde(flatten)]
    pub confirmation: Confirmation,
}

// POST /auth/social: what Apple's or Google's sign-in sheet gave the app
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SocialLogin {
    pub provider: String, // "apple" or "google"
    pub id_token: String,
    // Apple only: a one-time code, swapped for the token to revoke when the account is deleted
    pub code: Option<String>,
    // Apple only: the code came through the Android app's page (social::apple_to_android)
    #[serde(default)]
    pub android: bool,
    // Apple gives the app the member's name on their first sign-in only, and never in the token
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    #[serde(default)]
    pub remember: bool,
    // Sent again after t("account.deactivated") to switch it back on
    #[serde(default)]
    pub reactivate: bool,
    // Sent again with the account's password when the first answer was 409: linking a sign-in to
    // an account that has a password needs it (social::check_link_password)
    pub password: Option<String>,
}

#[derive(Deserialize)]
pub struct CodeRequest {
    pub code: String,
}

#[derive(Deserialize)]
pub struct VerifyRequest {
    pub challenge: String,
    pub code: String,
    #[serde(default)]
    pub remember: bool,
}

#[derive(Clone, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NewSet {
    pub weight_kg: f64,
    pub reps: i32,
    pub rir: Option<i32>, // reps in reserve; only sent when the member has "Show RIR" on
    pub side: Option<String>, // "L" or "R" for one side of a unilateral exercise; None = both
    // "warmup", "drop" or "failure"; None = a normal working set (and what older apps send)
    #[serde(rename = "type")]
    pub set_type: Option<String>,
    // A bodyweight exercise's set: the member's body weight, with weight_kg the added weight.
    // None = any other set (and what older apps send)
    pub body_weight_kg: Option<f64>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewWorkoutExercise {
    pub exercise_id: i32,
    pub sets: Vec<NewSet>,
    // Done as a superset with the exercise after it. Older apps leave it out: not in one
    #[serde(default)]
    pub superset_with_next: bool,
    // The member's note on it; None or "" = none. Older apps leave it out, so an edit from one
    // drops it, which only a workout saved by a newer app could have
    pub notes: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewWorkout {
    pub name: String,
    pub date: DateTime<Utc>,
    // "" = none. Left out (older apps) = none on a new workout, and on an edit the saved notes stay
    pub notes: Option<String>,
    // Made on the phone, so a save that is sent twice is stored once
    pub client_id: Option<String>,
    // Made by the tap on Finish. The same client_id with another one is the same workout finished on
    // another device too. None = an app from before it
    pub save_id: Option<String>,
    pub duration_sec: Option<i32>,
    #[serde(default)]
    pub exercises: Vec<NewWorkoutExercise>,
}

// GET /account?photo=false: everything but the photo
#[derive(Deserialize)]
pub struct ProfileQuery {
    pub photo: Option<bool>,
}

// POST /workouts/import: workouts from another app's CSV, saved together
#[derive(Deserialize)]
pub struct NewWorkouts {
    pub workouts: Vec<NewWorkout>,
}

#[derive(Serialize)]
pub struct Imported {
    pub saved: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Workout {
    pub id: i32,
    pub name: String,
    pub date: DateTime<Utc>,
    pub notes: Option<String>,
    pub duration_sec: Option<i32>,
    pub sets: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoggedSet {
    pub weight_kg: f64,
    pub reps: i32,
    pub rir: Option<i32>,
    pub side: Option<String>,
    #[serde(rename = "type")]
    pub set_type: Option<String>,
    pub body_weight_kg: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoggedExercise {
    pub exercise_id: i32,
    pub name: String,
    // So a workout opened for editing gets its plate calculator and Unilateral box back
    pub equipment: Option<String>,
    pub sets: Vec<LoggedSet>,
    pub superset_with_next: bool, // done as a superset with the exercise after it
    pub notes: Option<String>,
}

// To save a workout already logged again, with more in it (add_missing_sets)
impl From<LoggedExercise> for NewWorkoutExercise {
    fn from(e: LoggedExercise) -> Self {
        let set = |s: LoggedSet| NewSet {
            weight_kg: s.weight_kg,
            reps: s.reps,
            rir: s.rir,
            side: s.side,
            set_type: s.set_type,
            body_weight_kg: s.body_weight_kg,
        };
        NewWorkoutExercise {
            exercise_id: e.exercise_id,
            sets: e.sets.into_iter().map(set).collect(),
            superset_with_next: e.superset_with_next,
            notes: e.notes,
        }
    }
}

// GET /workouts?offset=200: the next page of History, older than the first `offset` workouts
#[derive(Deserialize)]
pub struct PageQuery {
    pub offset: Option<i32>,
}

// POST /workouts?import=true: a past workout from a CSV, which has its own allowance. Older apps only;
// ImportCard posts to /workouts/import now
#[derive(Deserialize)]
pub struct ImportQuery {
    pub import: Option<bool>,
}

// GET /exercises/{id}/best: the member's best working set on it so far, for PR alerts
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BestLift {
    pub e1rm_kg: Option<f64>, // estimated one-rep max (Epley); None = never done it
    // Most reps in one set with no weight (a pull-up, a dip), whose one-rep max is always 0;
    // None = never done it at 0 kg
    pub bodyweight_reps: Option<i32>,
    // Plus only (always None for free members): what last time's sets say about today
    pub next: Option<NextLift>,
    // Last time's sets, as GET /exercises/{id}/last gives them, so adding an exercise is one request
    pub previous: Vec<LoggedSet>,
}

// Plus: last time's heaviest working set, and whether to go up from it. The app adds one step
// (2 kg, 2.5 kg or 5 lb, by equipment and unit: progression.js) when `up`
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NextLift {
    pub top_kg: f64,
    pub up: bool,
}

// GET /exercises/{id}/best?reps=8: the reps the member's routine aims for; left out = the first
// working set's reps last time
#[derive(Deserialize)]
pub struct BestQuery {
    pub reps: Option<i32>,
}

// A routine as the app sends it: what's in it, in order
#[derive(Deserialize)]
pub struct NewRoutine {
    pub name: String,
    pub exercises: Vec<RoutineItem>,
    // Made on the phone, so one sent twice is stored once. An edit has none
    #[serde(rename = "clientId")]
    pub client_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineItem {
    pub exercise_id: i32,
    pub sets: i32,              // how many sets to do
    pub reps: Option<i32>,      // the reps to aim for; None = no target
    pub weight_kg: Option<f64>, // the weight to aim for; None = no target
    pub rir: Option<i32>,       // the RIR to aim for; None = no target
    // Done as a superset with the exercise after it. Older apps leave it out: not in one
    #[serde(default)]
    pub superset_with_next: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Routine {
    pub id: i32,
    pub name: String,
    pub exercises: Vec<RoutineExercise>,
    pub from_pt: bool, // added by the member's PT (KAN-28)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineExercise {
    pub exercise_id: i32,
    pub name: String,
    pub equipment: Option<String>,
    pub sets: i32,
    pub reps: Option<i32>,
    pub weight_kg: Option<f64>,
    pub rir: Option<i32>,
    pub superset_with_next: bool,
}

// One workout with everything logged in it
#[derive(Serialize)]
pub struct WorkoutDetail {
    #[serde(flatten)]
    pub workout: Workout,
    pub exercises: Vec<LoggedExercise>,
}
#[derive(Deserialize)]
pub struct ExerciseQuery {
    pub q: Option<String>,
    pub muscle: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewExercise {
    pub name: String,
    pub equipment: Option<String>,
    pub primary_muscles: Vec<String>,
    pub secondary_muscles: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Exercise {
    pub id: i32,
    pub name: String,
    pub equipment: Option<String>,
    pub primary_muscles: Vec<String>,
    pub secondary_muscles: Vec<String>,
    pub mine: bool, // the member added it themselves (Settings → My exercises); only they see it
    pub how_to: bool, // GET /exercises/{id}/how-to has steps for it
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserSummary {
    pub id: i32,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub email: String,
    pub active: bool,
    pub is_admin: bool,
    pub is_coach: bool,
    pub is_you: bool, // the admin who asked, so the screen can mark their own row
    pub totp_enabled: bool,
    pub logins: i32,
    pub last_login: Option<DateTime<Utc>>,
    pub failed_last_7d: i32,
    pub workouts: i32,
    pub created_at: Option<DateTime<Utc>>, // when they joined
}

#[derive(Deserialize)]
pub struct DaysQuery {
    pub days: Option<i32>,
}

// GET /admin/health: the database's side of Admin's Status card
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbHealth {
    pub query_ms: f64,
    pub used_mb: i64,
    pub max_mb: Option<i64>, // Azure SQL's size limit; None on SQL Server
}

#[derive(Serialize)]
pub struct DayCount {
    pub day: String, // YYYY-MM-DD, gym time
    pub kind: String,
    pub n: i32,
}

#[derive(Serialize, Deserialize)]
pub struct Claims {
    pub sub: String,
    pub exp: usize,
    // Login tokens only: must match Users.SessionVersion, so bumping it signs every session out
    #[serde(default)]
    pub ver: i32,
}

// The Admin screen's role menu (KAN-28): "admin", "pt" or "member"
#[derive(Deserialize)]
pub struct RoleChange {
    pub role: String,
}

// Who is logged in: the whole app reads it (App.jsx)
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub email: String,
    pub plus: bool,
    pub membership_status: Option<String>,
    pub membership_ends_at: Option<DateTime<Utc>>,
    pub avatar: Option<String>,
    // False for a member who joined with Apple or Google and hasn't chosen a password
    pub has_password: bool,
    // The sign-in services linked to the account: "apple", "google"
    pub logins: Vec<String>,
    // The privacy policy they last accepted (its Last updated date); the app asks again when it changes
    pub privacy_accepted: Option<NaiveDate>,
    // False until they've given a date of birth, which the app then asks for
    pub age_checked: bool,
    // Whether they said yes to marketing emails
    pub marketing: bool,
    // The language they picked for the app; none picked yet leaves each device in its own
    pub language: Option<String>,
    // PT coaching (KAN-28): this account is a PT; it has a PT now; invites to it waiting for an answer
    pub is_coach: bool,
    pub has_pt: bool,
    pub pt_invites: i32,
    // Messages kept from coaching that has ended: the PT tab stays for them
    pub past_pt: bool,
    // What's new: the live announcement, only until this member closes it (notices.rs)
    pub announcement: Option<Notice>,
}

// An announcement (What's new) or an item on What's coming up
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    pub id: i32,
    pub title: String,
    pub body: String,
    // Admin > Overview's "Posted"; announcements only
    #[serde(skip_serializing_if = "Option::is_none")]
    pub posted_at: Option<DateTime<Utc>>,
}

// POST /admin/announcement and /admin/upcoming
#[derive(Deserialize)]
pub struct NewNotice {
    pub title: String,
    pub body: String,
}

// PUT /account/announcement: the one the member closed
#[derive(Deserialize)]
pub struct SeenNotice {
    pub id: i32,
}

// What the member told the Calories screen. Every answer is optional; the same shape is sent back to them
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthProfile {
    pub goal: Option<String>,
    pub birth_date: Option<NaiveDate>, // a date, not an age: an age goes stale
    pub sex: Option<String>,           // None = prefer not to say
    pub height_cm: Option<f64>,
    pub activity: Option<i32>,    // 1 (sedentary) to 5 (very active)
    pub kcal_target: Option<i32>, // the member's own number, used instead of the estimate
    // Their own macros in grams, all three or none; set, they decide the calories too.
    // Missing (an app from before them) = none
    pub protein_target_g: Option<i32>,
    pub carbs_target_g: Option<i32>,
    pub fat_target_g: Option<i32>,
    pub weight_kg: Option<f64>, // read: their latest weight; write: logged against `today`
    #[serde(default, skip_serializing)]
    pub today: Option<NaiveDate>, // the member's own date, which can differ from the server's
    // Write: the targets the form was opened with, so an old form can't undo what their PT, or
    // another device, set since. None = an app from before it: saved as sent
    #[serde(default, skip_serializing)]
    pub was: Option<Targets>,
}

// The part of the profile a PT can set too
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Targets {
    pub goal: Option<String>,
    pub kcal_target: Option<i32>,
    pub protein_target_g: Option<i32>,
    pub carbs_target_g: Option<i32>,
    pub fat_target_g: Option<i32>,
}

impl HealthProfile {
    pub fn targets(&self) -> Targets {
        Targets {
            goal: self.goal.clone(),
            kcal_target: self.kcal_target,
            protein_target_g: self.protein_target_g,
            carbs_target_g: self.carbs_target_g,
            fat_target_g: self.fat_target_g,
        }
    }

    // What a member's PT may see and send: not their date of birth, sex, height or activity (KAN-28)
    pub fn without_answers(self) -> Self {
        HealthProfile {
            birth_date: None,
            sex: None,
            height_cm: None,
            activity: None,
            ..self
        }
    }
}

#[derive(Deserialize)]
pub struct DayQuery {
    pub date: NaiveDate,
}

// GET /me/food/recent?meal=breakfast: only that meal's foods. Without it, every meal's
#[derive(Deserialize)]
pub struct RecentFoodQuery {
    #[serde(default)]
    pub meal: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressPoint {
    // When the workout began (UTC); the app shows its day in the member's own time zone
    pub at: DateTime<Utc>,
    pub est_1rm_kg: f64,
    // Most reps in a set with no added weight, None with none: what a pull-up's chart draws
    pub reps: Option<i32>,
}

// GET /me/records: the member's best on one exercise, over every workout they've logged
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub exercise_id: i32,
    pub name: String,
    pub equipment: Option<String>,
    // When the workout it was first done in began (UTC)
    pub at: DateTime<Utc>,
    // One of the two: the best estimated one-rep max or, when that set had no weight added (a
    // pull-up, a push-up), the most reps in a set like it
    pub est_1rm_kg: Option<f64>,
    pub reps: Option<i32>,
    // There was an earlier workout to beat: a first time is no PR (isPr in progression.js)
    pub beat_earlier: bool,
    // None when nothing was ever lifted but the member themselves
    pub heaviest: Option<HeaviestSet>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeaviestSet {
    pub weight_kg: f64, // on a bodyweight exercise, what was added
    pub reps: i32,
    pub at: DateTime<Utc>,
}

// GET /me/year: when the member's year starts and ends (the next one's start), on their own clock
#[derive(Deserialize)]
pub struct YearQuery {
    pub from: DateTime<Utc>,
    pub to: DateTime<Utc>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YearReview {
    // When each workout of the year began, and of those, each with a PR
    pub workouts: Vec<DateTime<Utc>>,
    pub records: Vec<DateTime<Utc>>,
    pub duration_sec: i64,
    pub volume_kg: f64,
    pub lifts: Vec<YearLift>,   // the 3 best, by estimated one-rep max
    pub muscle: Option<String>, // the one with the most sets
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YearLift {
    pub name: String,
    pub est_1rm_kg: f64,
}

// How many minutes the member's clock is ahead of UTC, so a week starts at their own midnight
#[derive(Deserialize)]
pub struct InsightsQuery {
    pub offset: Option<i32>,
}

// GET /me/insights: the last weeks' food next to their training, oldest first, this week last
#[derive(Serialize)]
pub struct Insights {
    pub weeks: Vec<WeekInsight>,
    // Plus only, None (null) for everyone else: the exercises done in the most workouts, and the
    // member's goal and targets, which the app works the protein target out from
    pub lifts: Option<Vec<LiftWeeks>>,
    pub profile: Option<HealthProfile>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeekInsight {
    pub week: NaiveDate, // its Monday
    pub food_days: i32,
    pub workouts: i32,
    // Plus only. The averages are over the days with food, so None with no food as well
    pub avg_kcal: Option<f64>,
    pub avg_protein_g: Option<f64>,
    pub sets: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiftWeeks {
    pub name: String,
    pub est_1rm_kg: Vec<Option<f64>>, // the best in each of `weeks`, None in one without it
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewFood {
    pub date: NaiveDate,
    pub meal: String,
    pub name: String,
    pub kcal: i32,
    #[serde(default)]
    pub protein_g: f64,
    #[serde(default)]
    pub carbs_g: f64,
    #[serde(default)]
    pub fat_g: f64,
    // Made on the phone, so one sent twice is stored once
    pub client_id: Option<String>,
}

// Deserialize too: the app sends foods back to log several at once (POST /me/food/many, saved meals)
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Food {
    pub name: String,
    pub kcal: i32,
    pub protein_g: f64,
    pub carbs_g: f64,
    pub fat_g: f64,
}

#[derive(Serialize)]
pub struct FoodEntry {
    pub id: i32,
    pub meal: String,
    #[serde(flatten)]
    pub food: Food,
}

// GET /me/export?page=…: 0 = the newest page
#[derive(Deserialize)]
pub struct ExportQuery {
    #[serde(default)]
    pub page: i32,
    // Whether to count the pages. Only when asked: an app from before it can't read the answer
    #[serde(default)]
    pub count: bool,
}

// GET /me/export: everything the member has logged, a page at a time, for the Account screen's download
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Export {
    pub workouts: Vec<WorkoutDetail>,
    pub food: Vec<DatedFood>,
    pub body_weights: Vec<BodyWeight>,
    pub water: Vec<Water>,
    pub measurements: Vec<Measurement>,
    // There may be an older page
    pub more: bool,
    // How many pages there are in all, for how far along the download is
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pages: Option<i32>,
}

#[derive(Serialize)]
pub struct DatedFood {
    pub date: NaiveDate,
    pub meal: String,
    #[serde(flatten)]
    pub food: Food,
}

// One weigh-in: read from GET /me/weights, sent to PUT /me/weights
#[derive(Serialize, Deserialize)]
pub struct BodyWeight {
    pub date: NaiveDate,
    pub kg: f64,
}

// One day's water total: GET /me/water?date=…, PUT /me/water
#[derive(Serialize, Deserialize)]
pub struct Water {
    pub date: NaiveDate,
    pub ml: i32,
}

// POST /me/water: an amount to add to the day, or to take off (below 0)
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaterChange {
    pub date: NaiveDate,
    pub ml: i32,
    pub client_id: Option<String>, // as NewFood's
}

// One body measurement: read from GET /me/measurements, sent to PUT /me/measurements
#[derive(Serialize, Deserialize)]
pub struct Measurement {
    pub date: NaiveDate,
    pub part: String,
    pub cm: f64,
}

// POST /me/food/many: several foods into one meal at once (copying a day, logging a saved meal)
#[derive(Deserialize)]
pub struct NewFoods {
    pub date: NaiveDate,
    pub meal: String,
    pub foods: Vec<Food>,
    #[serde(rename = "clientId")]
    pub client_id: Option<String>, // as NewFood's, for all of them
}

// A saved meal ("My foods"): a name and the foods it logs. One food in it is a custom food
#[derive(Deserialize)]
pub struct NewSavedMeal {
    pub name: String,
    pub foods: Vec<Food>,
    #[serde(rename = "clientId")]
    pub client_id: Option<String>, // as NewFood's
}

#[derive(Serialize)]
pub struct SavedMeal {
    pub id: i32,
    pub name: String,
    // A recipe's (/me/recipes); a plain saved meal has neither, so /me/meals sends what it always did
    #[serde(skip_serializing_if = "Option::is_none")]
    pub servings: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    pub foods: Vec<Food>,
}

// A recipe (Plus): a saved meal that makes `servings` portions, with how to make it. Its own type,
// not NewSavedMeal's, so /me/meals, which any member can use, can't make one
#[derive(Deserialize)]
pub struct NewRecipe {
    pub name: String,
    pub servings: i32,
    #[serde(default)]
    pub method: String,
    pub foods: Vec<Food>,
    #[serde(rename = "clientId")]
    pub client_id: Option<String>, // as NewFood's; an edit has none
}

// A crash or uncaught error in a member's app, sent by CrashScreen.jsx and main.jsx
#[derive(Deserialize)]
pub struct ClientError {
    pub kind: String,
    pub message: String,
    #[serde(default)]
    pub stack: String,
}

// PT coaching (KAN-28) ---------------------------------------------------------------

// POST /coach/clients: the email a PT invites
#[derive(Deserialize)]
pub struct Invite {
    pub email: String,
}

// A row on the PT's Clients tab. name is only for an active client: a waiting invite shows its
// email alone, so the list never says whether an email has an account
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientLink {
    pub id: i32,
    pub email: String,
    pub name: Option<String>,
    pub status: String, // "invited" or "active"
    pub since: DateTime<Utc>,
}

// The PT side of a link, as the member sees it
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoachLink {
    pub id: i32,
    pub name: String, // their name, or their email if they gave none
    pub since: DateTime<Utc>,
    // Only on `past`
    pub ended_at: Option<DateTime<Utc>>,
    // The chat's newest message, if there is one
    pub last: Option<LastMessage>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LastMessage {
    pub mine: bool,
    pub text: String, // '' = deleted
    pub sent_at: DateTime<Utc>,
}

// GET /me/coach
#[derive(Serialize)]
pub struct MyCoach {
    pub invites: Vec<CoachLink>,
    pub active: Option<CoachLink>,
    // Coaching that has ended and left messages, which the member keeps until they delete them
    pub past: Vec<CoachLink>,
}

// A message as the one asking sees it: `mine` is who wrote it, `read_at` when the other one saw it.
// text '' = its writer deleted it
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: i32,
    pub mine: bool,
    pub text: String,
    pub send_id: String,
    pub sent_at: DateTime<Utc>,
    pub read_at: Option<DateTime<Utc>>,
    pub edited: bool,
}

// GET /chats/{id}/messages: a page of them, oldest first
#[derive(Serialize)]
pub struct Chat {
    pub messages: Vec<Message>,
    pub more: bool,  // there are older ones
    pub ended: bool, // the coaching has: to read, not to write in
}

#[derive(Deserialize)]
pub struct ChatQuery {
    pub before: Option<i32>, // a message's id: the page of older ones
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewMessage {
    pub text: String,
    pub send_id: String,
}

// PUT /chats/{id}/messages/{message}
#[derive(Deserialize)]
pub struct EditMessage {
    pub text: String,
}

// GET /chats/wait: the number its last answer gave, 0 the first time
#[derive(Serialize, Deserialize)]
pub struct News {
    #[serde(default)]
    pub seen: u64,
}

// PUT /chats/{id}/read: every message up to this one has been on screen
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadUpTo {
    pub up_to: i32,
}

#[derive(Deserialize)]
pub struct Report {
    pub why: String, // may be blank
}

// GET /chats/unread: one per chat with new messages. coach: the one asking is its PT
#[derive(Serialize)]
pub struct Unread {
    pub id: i32,
    pub coach: bool,
    pub count: i32,
}

// GET /me/push: the key a browser needs before it can ask for notifications (push.rs)
#[derive(Serialize)]
pub struct PushKey {
    pub key: String,
}

// POST /me/push: a browser's subscription, as its toJSON() gives it
#[derive(Deserialize)]
pub struct PushDevice {
    pub endpoint: String,
    pub keys: PushDeviceKeys,
    // False on one that only wants reminders. Missing (an app from before reminders) = messages
    #[serde(default = "yes")]
    pub messages: bool,
}

fn yes() -> bool {
    true
}

#[derive(Deserialize)]
pub struct PushDeviceKeys {
    pub p256dh: String,
    pub auth: String,
}

// DELETE /me/push
#[derive(Deserialize)]
pub struct PushGone {
    pub endpoint: String,
}

// GET and PUT /me/reminders: null = off. `zone` is the phone's time zone ("Australia/Sydney"), for the
// hours, and `lb` whether it shows weights in pounds; both only when saving
#[derive(Serialize, Deserialize)]
pub struct Reminders {
    pub train: Option<TrainReminder>,
    pub weigh: Option<WeighReminder>,
    #[serde(default, skip_serializing)]
    pub zone: String,
    #[serde(default, skip_serializing)]
    pub lb: bool,
}

#[derive(Serialize, Deserialize)]
pub struct TrainReminder {
    pub days: String, // "135": Monday, Wednesday and Friday
    pub hour: i32,
}

#[derive(Serialize, Deserialize)]
pub struct WeighReminder {
    pub hour: i32,
}

// GET and PUT /me/goal-weight; null = none
#[derive(Serialize, Deserialize)]
pub struct GoalWeight {
    pub kg: Option<f64>,
}

// The workout in progress (drafts.rs). `body` is the app's own JSON, kept as it's sent: only the
// member's own devices read it
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub client_id: String,
    pub version: i32,
    pub body: String,
}

// GET /me/draft?have=<clientId>
#[derive(Deserialize)]
pub struct DraftQuery {
    pub have: Option<String>,
}

// `finished` and `discarded` are about the one asked for (`have`)
#[derive(Serialize)]
pub struct DraftState {
    pub draft: Option<Draft>,
    pub finished: bool,
    pub discarded: bool,
}

// PUT /me/draft
#[derive(Serialize)]
pub struct DraftSaved {
    pub version: i32,
}
