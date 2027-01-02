import CryptoKit
import Foundation

// A CSV file read in, and everything logged written out as one: the website's rules (gym-web/src: importCsv.js,
// exportCsv.js and csvNames.js), checked against it by ImportTests.swift

// A food as GET /me/export sends it, with the day and meal it was eaten at
struct DatedFood: Codable, Equatable {
    var date: String
    var meal: Meal
    var food: Food

    private enum Keys: CodingKey { case date, meal }

    init(date: String, meal: Meal, food: Food) { (self.date, self.meal, self.food) = (date, meal, food) }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        (date, meal, food) = (try c.decode(String.self, forKey: .date), try c.decode(Meal.self, forKey: .meal), try Food(from: decoder))
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(date, forKey: .date)
        try c.encode(meal, forKey: .meal)
        try food.encode(to: encoder)
    }
}

struct DayWater: Codable, Equatable { var date: String, ml: Int }

// Everything logged, oldest first. GET /me/export sends it in pages, the newest first
struct WholeLog: Decodable {
    var more: Bool?
    var pages: Int? // on the first page
    var workouts: [WorkoutDetail]
    var food: [DatedFood]
    var bodyWeights: [WeighIn]
    var water: [DayWater]
    var measurements: [Tape]
}

extension Session {
    func wholeLog(onPage: (_ done: Int, _ pages: Int) -> Void = { _, _ in }) async throws -> WholeLog {
        var all: WholeLog = try await get("/me/export?page=0&count=true")
        var page = 1
        onPage(1, all.pages ?? 1)
        while all.more == true {
            let older: WholeLog = try await get("/me/export?page=\(page)")
            page += 1
            all.workouts = older.workouts + all.workouts
            all.food = older.food + all.food
            all.bodyWeights = older.bodyWeights + all.bodyWeights
            all.water = older.water + all.water
            all.measurements = older.measurements + all.measurements
            all.more = older.more
            onPage(page, all.pages ?? 1)
        }
        return all
    }
}

// What an export's cells call each set type, meal and body part: English in any language, as its headings are
private let csvNames = [
    "warmup": "Warm-up", "drop": "Drop set", "failure": "To failure", "breakfast": "Breakfast", "lunch": "Lunch", "dinner": "Dinner",
    "snacks": "Snacks", "waist": "Waist", "chest": "Chest", "hips": "Hips", "arm": "Arm", "thigh": "Thigh",
]

private extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }

    // The first `n` as the API counts them, where an emoji is two
    func cut(_ n: Int) -> String {
        var text = String(prefix(n))
        while text.utf16.count > n { text.removeLast() }
        return text
    }

    // Without the hidden and control characters the API refuses. Notes keep their line breaks
    func clean(keepLines: Bool) -> String {
        String(String.UnicodeScalarView(unicodeScalars.map { c in
            let hidden = c.properties.generalCategory == .control || ("\u{202A}"..."\u{202E}").contains(c) || ("\u{2066}"..."\u{2069}").contains(c)
            return hidden && !(keepLines && (c == "\n" || c == "\t")) ? " " : c
        })).trimmed
    }

    // As it was typed: the export puts a ' before text a spreadsheet would run as a formula
    var typed: String { (hasPrefix("'") && dropFirst().first.map { "=+-@\t\r".contains($0) } == true ? String(dropFirst()) : self).trimmed }

    var fromCsvName: String { csvNames.first { $0.value == self }?.key ?? self }

    // "82,5" or "82.5"
    var number: Double? {
        let text = trimmed
        let point = text.firstIndex(of: ",").map { text.replacingCharacters(in: $0...$0, with: ".") } ?? text
        return Double(point).flatMap { $0.isFinite ? $0 : nil }
    }

    // For one that becomes an Int, which closes the app if it's too big
    var smallNumber: Double? { number.flatMap { abs($0) < 1e9 ? $0 : nil } }
}

// MARK: Reading

struct CsvFile {
    struct Row: Decodable, Equatable {
        var weight: Double
        var reps: Int
        var type: SetType?
        var rir: Int?
        var side: String?
        var bodyWeightKg: Double?
    }
    struct Exercise: Decodable, Equatable { var name, superset: String, notes: String?, sets: [Row] }
    struct Workout: Equatable {
        var key = "" // tells one from another in the file
        var name: String
        var start: Date
        var durationSec: Double?
        var notes: String
        var exercises: [Exercise]
    }
    // Repnetic's own export has these sections too
    struct Log: Decodable, Equatable { var food: [DatedFood], bodyWeights: [WeighIn], water: [DayWater], measurements: [Tape] }

    static let example = """
        Date,Workout Name,Exercise Name,Set Order,Weight,Reps
        2026-05-11 18:30,Push day,Bench Press,W,40,10
        2026-05-11 18:30,Push day,Bench Press,1,80,8
        2026-05-11 18:30,Push day,Bench Press,2,80,7
        2026-05-11 18:30,Push day,Push-up,1,,15
        """

    var workouts: [Workout] // oldest first, with weights in the file's unit
    var unit: WeightUnit? // nil: the file doesn't say
    var skipped = 0 // sets with no reps: timed or cardio
    var log: Log?

    // Each name in the file and how many sets it has
    var names: [(name: String, sets: Int)] {
        var (order, sets) = ([String](), [String: Int]())
        for e in workouts.flatMap(\.exercises) {
            if sets[e.name] == nil { order.append(e.name) }
            sets[e.name, default: 0] += e.sets.count
        }
        return order.map { ($0, sets[$0]!) }
    }

    // One row of the file, read by whichever layout it has
    private struct Read {
        var key, name: String
        var start: Date?
        var durationSec: Double?
        var notes, exercise: String
        var superset = ""
        var isFirst = false // two of the same exercise in a row stay two
        var exerciseNotes = ""
        var reps: Double?
        var set: Row
    }

    // Three layouts: Title Case (Date, Exercise Name, Reps…), snake_case (start_time, exercise_title, reps…), and
    // Repnetic's own, in sections
    init(_ text: String) throws {
        let all = Self.cells(text)
        let sections = all.first.flatMap { Self.title($0) } == nil ? nil : Self.sections(all)
        let table = sections.map { $0["Workouts"] ?? [] } ?? all
        let (has, get) = Self.reader(table.first ?? [])
        let read: ((String) -> String) -> Read
        if sections != nil {
            (read, unit) = ({ Self.own($0) }, .kg)
        } else if has("date"), has("exercise name"), has("reps") {
            read = { Self.titleCase($0) }
        } else if has("start_time"), has("exercise_title"), has("reps") {
            (read, unit) = ({ Self.snakeCase($0) }, has("weight_lbs") ? .lb : has("weight_kg") ? .kg : nil)
        } else {
            throw Self.unreadable
        }

        var (found, places) = ([Workout](), [String: Int]())
        for (i, cells) in table.dropFirst().enumerated() {
            let r = read { get(cells, $0) }, exercise = r.exercise.trimmed
            guard let reps = r.reps, (1...1000).contains(reps), reps == reps.rounded(), !exercise.isEmpty else {
                skipped += 1
                continue
            }
            // The header is row 1. The export's title is a row above it
            guard let start = r.start else { throw ApiError(message: String(localized: "Repnetic can't read the date on row \(i + (sections == nil ? 2 : 3)) of this file.")) }
            let w = places[r.key] ?? found.count
            if w == found.count {
                places[r.key] = w
                found.append(Workout(key: r.key, name: r.name.trimmed, start: start, durationSec: r.durationSec, notes: "", exercises: []))
            }
            if found[w].notes.isEmpty { found[w].notes = r.notes.trimmed }
            // A set of another exercise, or superset, than the row before starts a new one
            if let last = found[w].exercises.last, last.name == exercise, last.superset == r.superset, !r.isFirst {} else {
                found[w].exercises.append(Exercise(name: exercise, superset: r.superset, notes: r.exerciseNotes, sets: []))
            }
            found[w].exercises[found[w].exercises.count - 1].sets.append(with(r.set) { $0.reps = Int(reps) })
        }
        workouts = found.enumerated().sorted { ($0.element.start, $0.offset) < ($1.element.start, $1.offset) }.map(\.element)
        log = try sections.map { try Self.readLog($0) }
    }

    private static let unreadable = ApiError(message: String(localized: "Repnetic can't read this file. It needs one row per set, with the date, exercise and reps: see What the file should look like."))

    // The cells, row by row. Quoted ones may hold the delimiter, "" and line breaks. It's a comma, or a semicolon when
    // the header row has more of those. By scalars, as "\r\n" is one Character
    static func cells(_ text: String) -> [[String]] {
        var src = Array(text.unicodeScalars)
        if src.first == "\u{FEFF}" { src.removeFirst() }
        let header = src.prefix { $0 != "\n" }
        let delimiter: Unicode.Scalar = header.count { $0 == ";" } > header.count { $0 == "," } ? ";" : ","
        var rows: [[String]] = [], row: [String] = [], cell = String.UnicodeScalarView(), quoted = false, i = 0
        func next() -> Unicode.Scalar? { i + 1 < src.count ? src[i + 1] : nil }
        func endCell() { row.append(String(cell)); cell.removeAll(keepingCapacity: true) }
        while i < src.count {
            let c = src[i]
            if quoted {
                if c != "\"" { cell.append(c) } else if next() == "\"" { cell.append("\""); i += 1 } else { quoted = false }
            } else if c == "\"" {
                quoted = true
            } else if c == delimiter {
                endCell()
            } else if c == "\n" || c == "\r" {
                if c == "\r", next() == "\n" { i += 1 }
                endCell()
                rows.append(row)
                row = []
            } else {
                cell.append(c)
            }
            i += 1
        }
        if !cell.isEmpty || !row.isEmpty { endCell(); rows.append(row) }
        return rows.filter { $0.contains { !$0.trimmed.isEmpty } }
    }

    // A cell by its heading, in small letters: "" for one the file doesn't have
    private static func reader(_ header: [String]) -> (has: (String) -> Bool, get: ([String], String) -> String) {
        let columns = Dictionary(header.enumerated().map { ($1.trimmed.lowercased(), $0) }, uniquingKeysWith: min)
        return ({ columns[$0] != nil }, { cells, name in columns[name].flatMap { cells.indices.contains($0) ? cells[$0] : nil } ?? "" })
    }

    // The export's sections start with a row that has nothing but their title
    private static func title(_ row: [String]) -> String? {
        guard let first = row.first?.trimmed, ["Workouts", "Calories", "Body weight", "Water", "Measurements"].contains(first), row.dropFirst().allSatisfy(\.trimmed.isEmpty) else { return nil }
        return first
    }
    private static func sections(_ rows: [[String]]) -> [String: [[String]]] {
        var (sections, now) = ([String: [[String]]](), "")
        for row in rows {
            if let title = title(row) { now = title; sections[now] = [] } else { sections[now]?.append(row) }
        }
        return sections
    }

    // In the phone's own time zone: "2026-05-11 18:30", "2026-05-11T18:30:00" or "11 May 2026, 18:30". One with a zone
    // ("…Z", "+02:00") keeps it
    static func date(_ text: String) -> Date? {
        let text = text.trimmed
        func number(_ s: Substring?) -> Int? { s.flatMap { Int($0) } }
        func date(_ year: Int?, _ month: Int?, _ day: Int?, _ hour: Int?, _ minute: Int?, _ second: Int?, zone: TimeZone = .current) -> Date? {
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = zone
            return calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour ?? 12, minute: minute ?? 0, second: second ?? 0))
        }
        if let m = text.firstMatch(of: /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/) {
            var zone = TimeZone.current
            if m.4 != nil, let z = text.firstMatch(of: /(?:([zZ])|([+\-])(\d{2}):?(\d{2}))$/) {
                let minutes = (number(z.3) ?? 0) * 60 + (number(z.4) ?? 0)
                zone = TimeZone(secondsFromGMT: (z.2 == "-" ? -60 : 60) * minutes) ?? .current
            }
            return date(number(m.1), number(m.2), number(m.3), number(m.4), number(m.5), number(m.6), zone: zone)
        }
        let months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
        guard let m = text.firstMatch(of: /^(\d{1,2}) ([A-Za-z]{3})[A-Za-z]* (\d{4}),? (\d{1,2}):(\d{2})/), let month = months.firstIndex(of: m.2.lowercased()) else { return nil }
        return date(number(m.3), month + 1, number(m.1), number(m.4), number(m.5), nil)
    }

    // "1h 5m", "45m", "01:02:00" (h:m:s) or "1:05" (h:m), in seconds
    static func duration(_ text: String) -> Double? {
        let text = text.trimmed
        if let m = text.wholeMatch(of: /(\d+):(\d{2})(?::(\d{2}))?/) {
            return (Double(m.1) ?? 0) * 3600 + (Double(m.2) ?? 0) * 60 + (m.3.flatMap { Double($0) } ?? 0)
        }
        let parts = text.matches(of: /(\d+)\s*([hmsHMS])/)
        return parts.isEmpty ? nil : parts.reduce(0) { $0 + (Double($1.1) ?? 0) * ["h": 3600, "m": 60, "s": 1][$1.2.lowercased()]! }
    }

    private static func setType(_ text: String) -> SetType? {
        switch text.trimmed.lowercased() {
        case "w", "warmup": .warmup
        case "d", "dropset": .drop
        case "f", "failure": .failure
        default: nil
        }
    }

    // RPE 8 is 2 reps in reserve
    private static func rir(_ rpe: Double?) -> Int? { rpe.flatMap { (1...10).contains($0) ? Int((10 - $0).rounded()) : nil } }

    private static func titleCase(_ get: (String) -> String) -> Read {
        Read(
            key: "\(get("date"))|\(get("workout name"))", name: get("workout name"), start: date(get("date")), durationSec: duration(get("duration")),
            notes: get("workout notes"), exercise: get("exercise name"), reps: get("reps").number,
            set: Row(weight: get("weight").number ?? 0, reps: 0, type: setType(get("set order")), rir: rir(get("rpe").number)))
    }

    private static func snakeCase(_ get: (String) -> String) -> Read {
        let start = date(get("start_time")), seconds = start.flatMap { start in date(get("end_time")).map { $0.timeIntervalSince(start) } }, kg = get("weight_kg")
        return Read(
            key: "\(get("start_time"))|\(get("title"))", name: get("title"), start: start, durationSec: seconds.flatMap { $0 > 0 ? $0 : nil },
            notes: get("description"), exercise: get("exercise_title"), superset: get("superset_id").trimmed, reps: get("reps").number,
            set: Row(weight: (kg.isEmpty ? get("weight_lbs") : kg).number ?? 0, reps: 0, type: setType(get("set_type")), rir: rir(get("rpe").number)))
    }

    private static func ownKey(_ day: String, _ time: String, _ name: String) -> String { "\(day) \(time)|\(name)" }

    private static func own(_ get: (String) -> String) -> Read {
        let day = get("date").trimmed, time = get("start time").trimmed, name = get("workout").typed, side = get("side").trimmed
        return Read(
            key: ownKey(day, time, name), name: name, start: date("\(day) \(time)"), durationSec: duration(get("duration")), notes: get("workout notes").typed,
            exercise: get("exercise").typed, superset: get("superset").trimmed, isFirst: get("set").trimmed == "1", exerciseNotes: get("notes").typed, reps: get("reps").number,
            set: Row(
                weight: get("weight (kg)").number ?? 0, reps: 0, type: SetType(rawValue: get("set type").fromCsvName), rir: get("rir").smallNumber.map { Int($0) },
                side: side.isEmpty ? nil : side, bodyWeightKg: get("body weight (kg)").number))
    }

    // The sections after Workouts
    private static func readLog(_ sections: [String: [[String]]]) throws -> Log {
        func rows<T>(_ title: String, _ read: (String, (String) -> String) throws -> T) throws -> [T] {
            let table = sections[title] ?? [], (_, get) = reader(table.first ?? [])
            return try table.dropFirst().map { cells in
                let date = get(cells, "date").trimmed
                guard date.wholeMatch(of: /\d{4}-\d{2}-\d{2}/) != nil else { throw ApiError(message: String(localized: "Repnetic can't read the date “\(date)” under \(title) in this file.")) }
                return try read(date) { get(cells, $0) }
            }
        }
        func need<T>(_ value: T?) throws -> T {
            guard let value else { throw unreadable }
            return value
        }
        return try Log(
            food: rows("Calories") { date, get in
                DatedFood(date: date, meal: try need(Meal(rawValue: get("meal").fromCsvName)), food: Food(
                    name: get("food").typed, kcal: try need(get("kcal").smallNumber), proteinG: try need(get("protein (g)").number),
                    carbsG: try need(get("carbs (g)").number), fatG: try need(get("fat (g)").number)))
            },
            bodyWeights: rows("Body weight") { date, get in WeighIn(date: date, kg: try need(get("weight (kg)").number)) },
            water: rows("Water") { date, get in DayWater(date: date, ml: Int(try need(get("water (ml)").smallNumber))) },
            measurements: rows("Measurements") { date, get in
                Tape(date: date, part: try need(Tape.Part(rawValue: get("body part").fromCsvName)), cm: try need(get("measurement (cm)").number))
            })
    }

    // MARK: What of it to save

    // Repnetic's own export may be of this very account: the workouts that aren't in it yet
    func newWorkouts(beside there: WholeLog) -> [Workout] {
        // One from before exports had a Start time has none in its key
        let have = Set(there.workouts.flatMap { w in ["", w.date.formatted(Date.VerbatimFormatStyle.clock)].map { Self.ownKey(Day.of(w.date), $0, w.name) } })
        return workouts.filter { !have.contains($0.key) }
    }
}

extension Date.VerbatimFormatStyle {
    static var clock: Self {
        .init(format: "\(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased)):\(minute: .twoDigits)", timeZone: .current, calendar: Calendar(identifier: .gregorian))
    }
}

// What's left to save of an export's other sections. A meal, or a day's number, already in the account stays as it is:
// food has no id to tell a second copy by, and a number may have been put right since. Over 10 years old is left out, as
// the API takes none
// shortcut: a request for each meal and each day's number; send them in batches, like workouts, if long logs take too long
struct NewLog {
    struct FoodsOf: Encodable, Decodable, Equatable { var date: String, meal: Meal, foods: [Food] }

    var food: [FoodsOf] = []
    var bodyWeights: [WeighIn] = []
    var water: [DayWater] = []
    var measurements: [Tape] = []
    var there = 0
    var old = 0

    init(_ log: CsvFile.Log, beside account: WholeLog, today: String = Day.today) {
        let oldest = Day.add(-3650, to: today)
        var (there, old) = (0, 0)
        func left<T>(_ list: [T], _ have: [T], _ date: (T) -> String, _ key: (T) -> String) -> [T] {
            let have = Set(have.map(key))
            return list.filter { x in
                if have.contains(key(x)) { there += 1; return false }
                if date(x) < oldest { old += 1; return false }
                return true
            }
        }
        for f in left(log.food, account.food, \.date, { "\($0.date)|\($0.meal)" }) {
            // The API takes 30 foods at once: a bigger meal goes in parts
            if let i = food.lastIndex(where: { $0.date == f.date && $0.meal == f.meal }), food[i].foods.count < 30 { food[i].foods.append(f.food) } else {
                food.append(FoodsOf(date: f.date, meal: f.meal, foods: [f.food]))
            }
        }
        bodyWeights = left(log.bodyWeights, account.bodyWeights, \.date, \.date)
        water = left(log.water, account.water, \.date, \.date)
        measurements = left(log.measurements, account.measurements, \.date) { "\($0.date)|\($0.part)" }
        (self.there, self.old) = (there, old)
    }
}

// Other apps' exercise names that words alone get wrong, and ours: copied from the website by gym-web/src/appImport.test.jsx
private let importNames = try! JSONDecoder().decode([String: String].self, from: Data(contentsOf: Bundle.main.url(forResource: "import_names", withExtension: "json")!))

// The library exercise each name in a file most likely is: its name and equipment have all of the words ("Overhead Press
// (Barbell)" is "Overhead Press", a barbell one), and the fewest words are in only one of the two names ("Squat (Barbell)"
// is "Barbell Squat"). A medium grip is the usual one, which other apps leave out. A name in importNames is looked up as
// ours, unless the library has the name itself (a member's own exercise). Left out: no match
func matchExercises(_ names: [String], _ library: [LibraryExercise]) -> [String: LibraryExercise] {
    func words(_ name: String) -> [String] {
        name.lowercased().replacing(/medium[- ]grip/, with: "").split { !($0.isASCII && ($0.isLetter || $0.isNumber)) }.map { w in String(w.count > 3 && w.hasSuffix("s") && !w.hasSuffix("ss") ? w.dropLast() : w) }
    }
    let known = library.map { (exercise: $0, words: Set(words($0.name)), equipment: words($0.equipment ?? "")) }
    let inLibrary = Set(library.map(\.name))
    return names.reduce(into: [:]) { found, name in
        let want = Set(words(inLibrary.contains(name) ? name : importNames[name] ?? name))
        guard !want.isEmpty else { return }
        found[name] = known.filter { want.subtracting($0.words).isSubset(of: $0.equipment) }
            .min { want.symmetricDifference($0.words).count < want.symmetricDifference($1.words).count }?.exercise
    }
}

extension CsvFile.Workout {
    // As POST /workouts takes it. `ids`: the library exercise each name is saved as, without the skipped ones. nil: nothing
    // is left to save
    func toSend(_ unit: WeightUnit, _ ids: [String: Int]) -> SentWorkout? {
        // The API's limits: up to 1000 kg, 50 sets an exercise, 50 exercises and 300 sets a workout
        var room = 300
        let kept = exercises.compactMap { e -> (superset: String, sent: SentWorkout.Exercise)? in
            guard let id = ids[e.name] else { return nil }
            let sets = e.sets.map { SentWorkout.Logged(weightKg: unit.toKg($0.weight), reps: $0.reps, rir: $0.rir, side: $0.side, type: $0.type, bodyWeightKg: $0.bodyWeightKg) }
                .filter { (0...1000).contains($0.weightKg) }.prefix(min(50, room))
            room -= sets.count
            return sets.isEmpty ? nil : (e.superset, .init(exerciseId: id, notes: (e.notes ?? "").clean(keepLines: true).cut(500), supersetWithNext: false, sets: Array(sets)))
        }.prefix(50)
        guard !kept.isEmpty else { return nil }
        let title = name.clean(keepLines: false).cut(200)
        return SentWorkout(
            clientId: importId, name: title.isEmpty ? String(localized: "Imported workout") : title, date: start, notes: notes.clean(keepLines: true).cut(2000),
            durationSec: durationSec.flatMap { $0 > 0 ? Int(min(86400, $0.rounded())) : nil },
            exercises: kept.indices.map { k in
                with(kept[k].sent) { $0.supersetWithNext = !kept[k].superset.isEmpty && k + 1 < kept.count && kept[k + 1].superset == kept[k].superset }
            })
    }

    // Made from its start and name, so importing the file again, here or on the website, saves each workout once
    var importId: String {
        let hex = SHA256.hash(data: Data("import|\(Int((start.timeIntervalSince1970 * 1000).rounded()))|\(name)".utf8)).prefix(16).map { String(format: "%02x", $0) }
        return [hex[0..<4], hex[4..<6], hex[6..<8], hex[8..<10], hex[10..<16]].map { $0.joined() }.joined(separator: "-")
    }
}

// MARK: Writing

extension WholeLog {
    // One CSV for Excel or Numbers, in five sections: a title row, its headings, then a row for each set, food, weigh-in,
    // day's water and measurement, with a blank row between. The import above reads it back
    var csv: String {
        // Text that starts like a formula gets a ' so a spreadsheet shows it rather than running it
        func safe(_ text: String?) -> String { text.map { $0.unicodeScalars.first.map { "=+-@\t\r".unicodeScalars.contains($0) } == true ? "'\($0)" : $0 } ?? "" }
        func name(_ key: String?) -> String { key.map { csvNames[$0] ?? $0 } ?? "" }
        func number(_ n: Double?) -> String { n.map(plain) ?? "" }
        func number(_ n: Int?) -> String { n.map { String($0) } ?? "" }
        func length(_ sec: Int?) -> String { sec.map { "\($0 / 3600):" + String(format: "%02d:%02d", $0 / 60 % 60, $0 % 60) } ?? "" }
        func cell(_ text: String) -> String {
            text.unicodeScalars.contains { ",\"\r\n".unicodeScalars.contains($0) } ? "\"\(text.replacingOccurrences(of: "\"", with: "\"\""))\"" : text
        }

        // On a bodyweight set, Weight is what was added and Body weight the member's. Notes are on the first set only
        let sets = workouts.flatMap { w -> [[String]] in
            let day = Day.of(w.date), time = w.date.formatted(Date.VerbatimFormatStyle.clock)
            let ids = w.exercises.indices.reduce(into: [Int]()) { ids, i in ids.append(i > 0 && w.exercises[i - 1].supersetWithNext ? ids[i - 1] : i) }
            return w.exercises.enumerated().flatMap { k, e in
                let together = ids.count { $0 == ids[k] } > 1 ? String(ids[k] + 1) : ""
                return e.sets.enumerated().map { i, s in
                    [
                        day, safe(w.name), safe(e.name), String(i + 1), name(s.type?.rawValue), s.side ?? "", number(s.weightKg), number(s.bodyWeightKg), String(s.reps), number(s.rir),
                        i == 0 ? safe(e.notes) : "", time, length(w.durationSec), together, k == 0 && i == 0 ? safe(w.notes) : "",
                    ]
                }
            }
        }
        let sections: [(title: String, head: [String], rows: [[String]])] = [
            ("Workouts", ["Date", "Workout", "Exercise", "Set", "Set type", "Side", "Weight (kg)", "Body weight (kg)", "Reps", "RIR", "Notes", "Start time", "Duration", "Superset", "Workout notes"], sets),
            ("Calories", ["Date", "Meal", "Food", "kcal", "Protein (g)", "Carbs (g)", "Fat (g)"], food.map {
                [$0.date, name($0.meal.rawValue), safe($0.food.name), number($0.food.kcal), number($0.food.proteinG), number($0.food.carbsG), number($0.food.fatG)]
            }),
            ("Body weight", ["Date", "Weight (kg)"], bodyWeights.map { [$0.date, number($0.kg)] }),
            ("Water", ["Date", "Water (ml)"], water.map { [$0.date, String($0.ml)] }),
            ("Measurements", ["Date", "Body part", "Measurement (cm)"], measurements.map { [$0.date, name($0.part.rawValue), number($0.cm)] }),
        ]
        return sections.map { s in ([[s.title], s.head] + s.rows).map { $0.map(cell).joined(separator: ",") }.joined(separator: "\r\n") }.joined(separator: "\r\n\r\n")
    }
}
