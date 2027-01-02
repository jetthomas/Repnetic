// Days and moments, as the database and the apps store and send them. jiff does the work; these only
// teach it SQL Server's DATE and DATETIME2
use std::fmt;

use jiff::{Timestamp, ToSpan, civil, fmt::temporal::DateTimePrinter, tz::TimeZone};
use serde::{Deserialize, Serialize, Serializer};
use tiberius::{ColumnData, FromSql, ToSql, error::Error, time};

// A calendar day, whatever the time zone: a DATE column, "2026-12-31" in JSON
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "civil::Date")]
pub struct Day(pub civil::Date);

// A moment: a DATETIME2 column holding UTC, "2026-12-31T09:00:00Z" in JSON
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Deserialize)]
pub struct Moment(pub Timestamp);

// One that may be missing, to save as NULL. Rust doesn't let us teach tiberius Option<Day> itself
pub struct OrNull<T>(pub Option<T>);

impl Day {
    // In UTC, so a member's own can be a day ahead or behind
    pub fn today() -> Day {
        Moment::now().day()
    }

    pub fn plus(self, days: i64) -> Day {
        Day(self.0 + days.days())
    }
}

impl Moment {
    pub fn now() -> Moment {
        Moment(Timestamp::now())
    }

    pub fn plus_minutes(self, minutes: i64) -> Moment {
        Moment(self.0 + minutes.minutes())
    }

    // The day it falls on in UTC
    pub fn day(self) -> Day {
        Day(self.0.to_zoned(TimeZone::UTC).date())
    }
}

// SQL Server's first day; what the apps send is checked here, so nothing earlier gets further
const FIRST: civil::Date = civil::date(1, 1, 1);

impl TryFrom<civil::Date> for Day {
    type Error = &'static str;
    fn try_from(date: civil::Date) -> Result<Day, &'static str> {
        if date < FIRST {
            return Err("a year before 1");
        }
        Ok(Day(date))
    }
}

impl fmt::Display for Day {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        self.0.fmt(f)
    }
}

// Seconds with 0, 3, 6 or 9 decimals, whichever loses nothing: what the phone apps have always been sent
impl fmt::Display for Moment {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        let decimals = match self.0.subsec_nanosecond() {
            0 => 0,
            n if n % 1_000_000 == 0 => 3,
            n if n % 1_000 == 0 => 6,
            _ => 9,
        };
        let printer = DateTimePrinter::new().precision(Some(decimals));
        f.write_str(&printer.timestamp_to_string(&self.0))
    }
}

impl Serialize for Moment {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.collect_str(self)
    }
}

fn to_date(date: civil::Date) -> time::Date {
    time::Date::new((date - FIRST).get_days().unsigned_abs())
}

fn from_date(date: time::Date) -> Result<civil::Date, Error> {
    FIRST
        .checked_add(i64::from(date.days()).days())
        .map_err(|e| Error::Conversion(e.to_string().into()))
}

impl ToSql for Day {
    fn to_sql(&self) -> ColumnData<'_> {
        ColumnData::Date(Some(to_date(self.0)))
    }
}

impl ToSql for Moment {
    fn to_sql(&self) -> ColumnData<'_> {
        let at = self.0.to_zoned(TimeZone::UTC);
        let since_midnight = at.time().duration_since(civil::Time::midnight());
        // DATETIME2 counts in 100 ns
        let time = time::Time::new((since_midnight.as_nanos() / 100) as u64, 7);
        ColumnData::DateTime2(Some(time::DateTime2::new(to_date(at.date()), time)))
    }
}

impl ToSql for OrNull<Day> {
    fn to_sql(&self) -> ColumnData<'_> {
        self.0.as_ref().map_or(ColumnData::Date(None), Day::to_sql)
    }
}

impl ToSql for OrNull<Moment> {
    fn to_sql(&self) -> ColumnData<'_> {
        self.0
            .as_ref()
            .map_or(ColumnData::DateTime2(None), Moment::to_sql)
    }
}

impl FromSql<'_> for Day {
    fn from_sql(value: &ColumnData<'static>) -> Result<Option<Day>, Error> {
        match value {
            ColumnData::Date(d) => Ok(d.map(from_date).transpose()?.map(Day)),
            v => Err(Error::Conversion(format!("{v:?} isn't a day").into())),
        }
    }
}

impl FromSql<'_> for Moment {
    fn from_sql(value: &ColumnData<'static>) -> Result<Option<Moment>, Error> {
        match value {
            ColumnData::DateTime2(None) => Ok(None),
            ColumnData::DateTime2(Some(at)) => {
                let tick = 10_i64.pow(9 - u32::from(at.time().scale()));
                let nanos = at.time().increments() as i64 * tick;
                from_date(at.date())?
                    .at(0, 0, 0, 0)
                    .to_zoned(TimeZone::UTC)
                    .and_then(|midnight| midnight.timestamp().checked_add(nanos.nanoseconds()))
                    .map(|at| Some(Moment(at)))
                    .map_err(|e| Error::Conversion(e.to_string().into()))
            }
            v => Err(Error::Conversion(format!("{v:?} isn't a time").into())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn moment(s: &str) -> Moment {
        serde_json::from_value(s.into()).unwrap()
    }

    // The phone apps and the website read these, so their form can't change
    #[test]
    fn days_and_moments_are_sent_as_they_always_were() {
        let sent = |s: &str| serde_json::to_value(moment(s)).unwrap();
        for (given, out) in [
            ("2026-12-31T09:00:00Z", "2026-12-31T09:00:00Z"),
            ("2026-12-31T20:00:00+11:00", "2026-12-31T09:00:00Z"),
            ("2026-12-31T09:00:00.12Z", "2026-12-31T09:00:00.120Z"),
            ("2026-12-31T09:00:00.1234Z", "2026-12-31T09:00:00.123400Z"),
            (
                "2026-12-31T09:00:00.1234567Z",
                "2026-12-31T09:00:00.123456700Z",
            ),
        ] {
            assert_eq!(sent(given), out);
        }
        let day: Day = serde_json::from_value("2026-02-28".into()).unwrap();
        assert_eq!(serde_json::to_value(day.plus(1)).unwrap(), "2026-03-01");
        for bad in ["2026-02-30", "-000005-01-01", "", "yesterday"] {
            assert!(serde_json::from_value::<Day>(bad.into()).is_err(), "{bad}");
        }
        let no_zone = serde_json::from_value::<Moment>("2026-12-31T09:00:00".into());
        assert!(no_zone.is_err(), "which moment that is, nobody knows");
    }

    // What SQL Server itself makes of them, both ways
    #[tokio::test]
    #[ignore = "needs SQL Server"]
    async fn sql_server_reads_them_as_the_same_day_and_moment() {
        let mut db = crate::state::test_db().await;
        let at = moment("2026-12-31T23:59:59.1234567Z");
        let row = crate::state::one_row(
            &mut db,
            "SELECT CONVERT(VARCHAR(40), @P1, 126) AS D, CONVERT(VARCHAR(40), @P2, 126) AS T,
                CAST('2024-02-29' AS DATE) AS Leap, CAST('2024-02-29T01:02:03.004' AS DATETIME2(3)) AS Ms,
                @P3 AS NoDay, @P4 AS NoTime",
            &[
                &at.day(),
                &at,
                &OrNull::<Day>(None),
                &OrNull::<Moment>(None),
            ],
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(row.get("D"), Some("2026-12-31"));
        assert_eq!(row.get("T"), Some("2026-12-31T23:59:59.1234567"));
        assert_eq!(row.get("Leap"), Some(Day(civil::date(2024, 2, 29))));
        assert_eq!(row.get("Ms"), Some(moment("2024-02-29T01:02:03.004Z")));
        assert_eq!(row.get::<Day, _>("NoDay"), None);
        assert_eq!(row.get::<Moment, _>("NoTime"), None);
        for (day, at) in [
            ("0001-01-01", "1969-12-31T23:59:59.9999999Z"),
            ("1900-02-28", "2026-12-31T00:00:00Z"),
            ("9999-12-31", "0001-01-01T00:00:00Z"),
        ] {
            let (day, at) = (Day(day.parse().unwrap()), moment(at));
            let sql = "SELECT @P1 AS D, @P2 AS T";
            let row = crate::state::one_row(&mut db, sql, &[&day, &at]).await;
            let row = row.unwrap().unwrap();
            assert_eq!((row.get("D"), row.get("T")), (Some(day), Some(at)));
        }
    }
}
