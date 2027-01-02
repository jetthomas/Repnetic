-- Every table, column and index the API uses. Run as your ADMIN user (not gym_app), before
-- security.sql. Safe to run again: it skips whatever already exists, so an existing database
-- only gets what's new (e.g. the Events indexes).
-- Change Repnetic if your DB_NAME differs.
USE Repnetic;
-- The filtered indexes on dbo.Coaching need it, and so does every procedure that writes to that table
-- (it's saved with the procedure). SSMS and VS Code have it on already; sqlcmd (CI) doesn't
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Users', 'U') IS NULL
    CREATE TABLE dbo.Users (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Email NVARCHAR(256) NOT NULL UNIQUE,
        PasswordHash NVARCHAR(512) NOT NULL,
        FirstName NVARCHAR(100) NULL,
        LastName NVARCHAR(100) NULL,
        Active BIT NOT NULL DEFAULT 1,
        CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        IsAdmin BIT NOT NULL DEFAULT 0,
        TotpSecret NVARCHAR(64) NULL,
        TotpEnabled BIT NOT NULL DEFAULT 0,
        SessionVersion INT NOT NULL DEFAULT 0,
        LastTotpStep BIGINT NULL,
        TotpFailures INT NOT NULL DEFAULT 0,
        EmailVerified BIT NOT NULL DEFAULT 0
    );
IF OBJECT_ID('dbo.Workouts', 'U') IS NULL
    CREATE TABLE dbo.Workouts (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        [Date] DATETIME2 NOT NULL,
        Name NVARCHAR(200) NOT NULL,
        Notes NVARCHAR(MAX) NULL,
        DurationSec INT NULL,
        ClientId VARCHAR(36) NOT NULL
            CONSTRAINT DF_Workouts_ClientId DEFAULT CONVERT(VARCHAR(36), NEWID()),
        -- One workout per (member, ClientId): a save that is sent twice is stored once
        CONSTRAINT UX_Workouts_User_Client UNIQUE (UserId, ClientId)
    );
IF OBJECT_ID('dbo.Events', 'U') IS NULL
    CREATE TABLE dbo.Events (
        Id BIGINT IDENTITY(1,1) PRIMARY KEY,
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        Kind NVARCHAR(20) NOT NULL,
        At DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
    );
IF OBJECT_ID('dbo.RecoveryCodes', 'U') IS NULL
    CREATE TABLE dbo.RecoveryCodes (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        CodeHash NVARCHAR(200) NOT NULL,
        UsedAt DATETIME2 NULL
    );
IF OBJECT_ID('dbo.Exercises', 'U') IS NULL
    CREATE TABLE dbo.Exercises (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(200) NOT NULL,
        Category NVARCHAR(30) NULL,
        Equipment NVARCHAR(30) NULL,
        SourceId NVARCHAR(100) NULL,      -- the free-exercise-db id; NULL for ones an admin added
        CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
    );
IF OBJECT_ID('dbo.ExerciseMuscles', 'U') IS NULL
    CREATE TABLE dbo.ExerciseMuscles (
        ExerciseId INT NOT NULL REFERENCES dbo.Exercises(Id) ON DELETE CASCADE,
        Muscle NVARCHAR(20) NOT NULL,
        Role NVARCHAR(9) NOT NULL CHECK (Role IN ('primary', 'secondary')),
        PRIMARY KEY (ExerciseId, Muscle)
    );
IF OBJECT_ID('dbo.WorkoutExercises', 'U') IS NULL
    CREATE TABLE dbo.WorkoutExercises (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        WorkoutId INT NOT NULL REFERENCES dbo.Workouts(Id) ON DELETE CASCADE,
        ExerciseId INT NOT NULL REFERENCES dbo.Exercises(Id),
        Position INT NOT NULL
    );
IF OBJECT_ID('dbo.Sets', 'U') IS NULL
    CREATE TABLE dbo.Sets (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        WorkoutExerciseId INT NOT NULL REFERENCES dbo.WorkoutExercises(Id) ON DELETE CASCADE,
        Position INT NOT NULL,
        WeightKg FLOAT NOT NULL,
        Reps INT NOT NULL,
        Rir INT NULL
    );
IF OBJECT_ID('dbo.Profiles', 'U') IS NULL
    CREATE TABLE dbo.Profiles (
        UserId INT NOT NULL PRIMARY KEY REFERENCES dbo.Users(Id),
        Goal NVARCHAR(9) NULL,
        BirthDate DATE NULL,
        Sex NVARCHAR(6) NULL,
        HeightCm FLOAT NULL,
        Activity INT NULL,
        KcalTarget INT NULL
    );
IF OBJECT_ID('dbo.BodyWeights', 'U') IS NULL
    CREATE TABLE dbo.BodyWeights (
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        [Date] DATE NOT NULL,
        Kg FLOAT NOT NULL,
        PRIMARY KEY (UserId, [Date])  -- one weight per member per day
    );
IF OBJECT_ID('dbo.FoodEntries', 'U') IS NULL
    CREATE TABLE dbo.FoodEntries (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        [Date] DATE NOT NULL,
        Meal NVARCHAR(9) NOT NULL,
        Name NVARCHAR(100) NOT NULL,
        Kcal INT NOT NULL,
        ProteinG FLOAT NOT NULL,
        CarbsG FLOAT NOT NULL,
        FatG FLOAT NOT NULL,
        INDEX IX_FoodEntries_UserId_Date (UserId, [Date])
    );
GO

-- Indexes (the gym_app login can't create them, so they live here)
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Workouts_UserId_Date')
    CREATE INDEX IX_Workouts_UserId_Date ON dbo.Workouts (UserId, [Date] DESC);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_WorkoutExercises_WorkoutId')
    CREATE INDEX IX_WorkoutExercises_WorkoutId ON dbo.WorkoutExercises (WorkoutId);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_WorkoutExercises_ExerciseId')
    CREATE INDEX IX_WorkoutExercises_ExerciseId ON dbo.WorkoutExercises (ExerciseId);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Sets_WorkoutExerciseId')
    CREATE INDEX IX_Sets_WorkoutExerciseId ON dbo.Sets (WorkoutExerciseId);
-- last_visit (every login) and list_users (Admin screen)
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Events_UserId_Kind_At')
    CREATE INDEX IX_Events_UserId_Kind_At ON dbo.Events (UserId, Kind, At);
-- admin_stats
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Events_At')
    CREATE INDEX IX_Events_At ON dbo.Events (At) INCLUDE (Kind);
GO

-- Repnetic Plus (Stripe). Added to Users rather than a new table: one membership per member
IF COL_LENGTH('dbo.Users', 'StripeCustomerId') IS NULL
    ALTER TABLE dbo.Users ADD
        StripeCustomerId NVARCHAR(255) NULL,  -- cus_..., made the first time they join
        MembershipStatus NVARCHAR(20) NULL,   -- Stripe's subscription status; NULL = never joined
        MembershipEndsAt DATETIME2 NULL;      -- end of the period they've paid for, in UTC
GO
-- The webhook finds the member by their Stripe customer id
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Users_StripeCustomerId')
    CREATE INDEX IX_Users_StripeCustomerId ON dbo.Users (StripeCustomerId);
-- Foods found by barcode, shared by every member (not member data, so no row-level security)
IF OBJECT_ID('dbo.BarcodeFoods', 'U') IS NULL
    CREATE TABLE dbo.BarcodeFoods (
        Code VARCHAR(14) NOT NULL PRIMARY KEY,
        Name NVARCHAR(100) NOT NULL,
        Kcal INT NOT NULL,
        ProteinG FLOAT NOT NULL,
        CarbsG FLOAT NOT NULL,
        FatG FLOAT NOT NULL,
        FetchedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
    );
GO

-- Profile picture: base64 of a 256 px JPEG. VARCHAR, not NVARCHAR: base64 is plain ASCII
IF COL_LENGTH('dbo.Users', 'Avatar') IS NULL
    ALTER TABLE dbo.Users ADD Avatar VARCHAR(MAX) NULL;
GO

-- Unilateral sets: 'L' or 'R' for one side; NULL = both sides, as every set before this
IF COL_LENGTH('dbo.Sets', 'Side') IS NULL
    ALTER TABLE dbo.Sets ADD Side CHAR(1) NULL CHECK (Side IN ('L', 'R'));
GO

-- Set types: 'warmup', 'drop' or 'failure'; NULL = a normal working set, as every set before this.
-- Warm-ups don't count toward volume, muscle sets or one-rep maxes
IF COL_LENGTH('dbo.Sets', 'Type') IS NULL
    ALTER TABLE dbo.Sets ADD Type VARCHAR(7) NULL CHECK (Type IN ('warmup', 'drop', 'failure'));
GO

-- A member's own exercises, seen only by them: OwnerUserId is who made it; NULL = the shared library
IF COL_LENGTH('dbo.Exercises', 'OwnerUserId') IS NULL
    ALTER TABLE dbo.Exercises ADD OwnerUserId INT NULL REFERENCES dbo.Users(Id);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Exercises_OwnerUserId')
    CREATE INDEX IX_Exercises_OwnerUserId ON dbo.Exercises (OwnerUserId);
GO

-- Routines: a member's own workout plans, started in one tap from the Workout tab
IF OBJECT_ID('dbo.Routines', 'U') IS NULL
    CREATE TABLE dbo.Routines (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        Name NVARCHAR(200) NOT NULL,
        CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
    );
-- What's in one, in order: how many sets of each exercise, and the reps to aim for (NULL = none).
-- Deleting the routine or the exercise removes the row, so a library change never blocks either
IF OBJECT_ID('dbo.RoutineExercises', 'U') IS NULL
    CREATE TABLE dbo.RoutineExercises (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        RoutineId INT NOT NULL REFERENCES dbo.Routines(Id) ON DELETE CASCADE,
        ExerciseId INT NOT NULL REFERENCES dbo.Exercises(Id) ON DELETE CASCADE,
        Position INT NOT NULL,
        Sets INT NOT NULL,
        Reps INT NULL,
        INDEX IX_RoutineExercises_RoutineId (RoutineId)
    );
GO
-- The weight (kg) and RIR to aim for on each of a routine's exercises; NULL = no target
IF COL_LENGTH('dbo.RoutineExercises', 'WeightKg') IS NULL
    ALTER TABLE dbo.RoutineExercises ADD WeightKg FLOAT NULL, Rir INT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Routines_UserId')
    CREATE INDEX IX_Routines_UserId ON dbo.Routines (UserId);
GO
-- Deleting an exercise deletes its routine rows (ON DELETE CASCADE). Without this the cascade reads
-- every row and locks them all, so two members deleting their accounts at once deadlocked
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_RoutineExercises_ExerciseId')
    CREATE INDEX IX_RoutineExercises_ExerciseId ON dbo.RoutineExercises (ExerciseId);
GO

-- Saved meals ("My foods" on the Calories screen): foods a member logs together in one tap.
-- One with a single food is a custom food
IF OBJECT_ID('dbo.SavedMeals', 'U') IS NULL
    CREATE TABLE dbo.SavedMeals (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        Name NVARCHAR(100) NOT NULL,
        INDEX IX_SavedMeals_UserId (UserId)
    );
-- What's in one, in order; the same columns as FoodEntries. Deleting the meal removes them
IF OBJECT_ID('dbo.SavedMealFoods', 'U') IS NULL
    CREATE TABLE dbo.SavedMealFoods (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        SavedMealId INT NOT NULL REFERENCES dbo.SavedMeals(Id) ON DELETE CASCADE,
        Position INT NOT NULL,
        Name NVARCHAR(100) NOT NULL,
        Kcal INT NOT NULL,
        ProteinG FLOAT NOT NULL,
        CarbsG FLOAT NOT NULL,
        FatG FLOAT NOT NULL,
        INDEX IX_SavedMealFoods_SavedMealId (SavedMealId)
    );
GO

-- Recipes (Plus): a saved meal with the servings it makes and how to make it. NULL Servings is a
-- plain saved meal, which /me/meals lists; a number is a recipe, which /me/recipes lists
IF COL_LENGTH('dbo.SavedMeals', 'Servings') IS NULL
    ALTER TABLE dbo.SavedMeals ADD Servings INT NULL;
IF COL_LENGTH('dbo.SavedMeals', 'Method') IS NULL
    ALTER TABLE dbo.SavedMeals ADD Method NVARCHAR(2000) NULL;
GO

-- Supersets: 1 = done as a superset with the exercise after it (the next Position); 0 = not,
-- as every exercise before this. Adjacent linked exercises make one superset
IF COL_LENGTH('dbo.WorkoutExercises', 'SupersetWithNext') IS NULL
    ALTER TABLE dbo.WorkoutExercises ADD SupersetWithNext BIT NOT NULL DEFAULT 0;
IF COL_LENGTH('dbo.RoutineExercises', 'SupersetWithNext') IS NULL
    ALTER TABLE dbo.RoutineExercises ADD SupersetWithNext BIT NOT NULL DEFAULT 0;
GO

-- A member's note on one exercise in one workout ("seat on 4", "left knee sore"); NULL = none
IF COL_LENGTH('dbo.WorkoutExercises', 'Notes') IS NULL
    ALTER TABLE dbo.WorkoutExercises ADD Notes NVARCHAR(500) NULL;
GO

-- A bodyweight exercise's set (a pull-up, a dip): the member's body weight then, on top of the
-- added weight in WeightKg. One-rep maxes and volume count both. NULL = none (any other set)
IF COL_LENGTH('dbo.Sets', 'BodyWeightKg') IS NULL
    ALTER TABLE dbo.Sets ADD BodyWeightKg FLOAT NULL;
GO

-- A member's own daily macros in grams, used instead of the estimated split; their calorie target
-- is then 4 × protein + 4 × carbs + 9 × fat. All three or none (the API checks); NULL = not set
IF COL_LENGTH('dbo.Profiles', 'ProteinTargetG') IS NULL
    ALTER TABLE dbo.Profiles ADD ProteinTargetG INT NULL, CarbsTargetG INT NULL, FatTargetG INT NULL;
GO

-- The body weight a member is aiming for (the Weight card); NULL = none
IF COL_LENGTH('dbo.Profiles', 'GoalKg') IS NULL
    ALTER TABLE dbo.Profiles ADD GoalKg FLOAT NULL;
GO

-- Sign in with Apple or Google. A member who joined that way has no password: PasswordHash is NULL
-- until they choose one with Forgot password
IF COLUMNPROPERTY(OBJECT_ID('dbo.Users'), 'PasswordHash', 'AllowsNull') = 0
    ALTER TABLE dbo.Users ALTER COLUMN PasswordHash NVARCHAR(512) NULL;
-- One row per Apple or Google account linked to a member. Subject is that service's id for the
-- person, which never changes (an email can). Apple's refresh token is kept only to revoke it when
-- the member deletes their account, as Apple requires, and sealed with TOTP_KEY like a 2FA secret;
-- AppleClientId is the app it was issued to
IF OBJECT_ID('dbo.UserLogins', 'U') IS NULL
    CREATE TABLE dbo.UserLogins (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        Provider VARCHAR(10) NOT NULL,  -- 'apple' or 'google'
        Subject NVARCHAR(255) NOT NULL,
        AppleClientId NVARCHAR(255) NULL,
        AppleRefreshToken NVARCHAR(1000) NULL,
        CONSTRAINT UX_UserLogins_Provider_Subject UNIQUE (Provider, Subject),
        INDEX IX_UserLogins_UserId (UserId)
    );
GO

-- Deleting an account (DELETE /auth/erase): everything the member owns, then the member, in one
-- transaction. gym_app has no DELETE on Users or Events (security.sql); it may only run this, and
-- it takes no id: it deletes the member the connection is tagged with (set_user), nobody else
CREATE OR ALTER PROCEDURE dbo.DeleteMember
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;  -- any error undoes all of it
    DECLARE @UserId INT = CAST(SESSION_CONTEXT(N'UserId') AS INT);
    IF @UserId IS NULL
        THROW 50000, 'DeleteMember: the connection has no member', 1;
    DECLARE @Email NVARCHAR(256) = (SELECT Email FROM dbo.Users WHERE Id = @UserId);
    BEGIN TRANSACTION;
    DELETE FROM dbo.Workouts WHERE UserId = @UserId;  -- their exercises and sets cascade
    DELETE FROM dbo.Routines WHERE UserId = @UserId;  -- and the exercises in them
    -- After the workouts, which were the only ones using them; their muscle rows cascade
    DELETE FROM dbo.Exercises WHERE OwnerUserId = @UserId;
    DELETE FROM dbo.FoodEntries WHERE UserId = @UserId;
    DELETE FROM dbo.SavedMeals WHERE UserId = @UserId;  -- their foods cascade
    DELETE FROM dbo.BodyWeights WHERE UserId = @UserId;
    DELETE FROM dbo.Profiles WHERE UserId = @UserId;
    DELETE FROM dbo.RecoveryCodes WHERE UserId = @UserId;
    DELETE FROM dbo.UserLogins WHERE UserId = @UserId;
    DELETE FROM dbo.Events WHERE UserId = @UserId;
    DELETE FROM dbo.WaterIntake WHERE UserId = @UserId;
    DELETE FROM dbo.BodyMeasurements WHERE UserId = @UserId;
    DELETE FROM dbo.PushDevices WHERE UserId = @UserId;
    DELETE FROM dbo.Reminders WHERE UserId = @UserId;
    DELETE FROM dbo.WorkoutDrafts WHERE UserId = @UserId;
    DELETE FROM dbo.MissedMail WHERE Email = @Email;
    -- PT coaching: their links either way, and invites sent to their email (KAN-28). By email only
    -- while no client took it: an email can move to another member, whose links and blocks it isn't.
    -- Their messages cascade, both ends' of them
    DELETE FROM dbo.Coaching WHERE CoachId = @UserId OR ClientId = @UserId
        OR (Email = @Email AND ClientId IS NULL);
    -- Their rate-limit counts, which name them by id or email (the per-IP ones aren't theirs alone).
    -- The table is made further down; a procedure may name a table that doesn't exist yet
    -- Mail counts are mail:<email>:<ip> (once mail:<email>); LEFT, not LIKE, because an email's _ or %
    -- would be a LIKE wildcard
    DELETE FROM dbo.RateLimits
    WHERE Bucket LIKE CONCAT(N'login:', @UserId, N':%')
       OR Bucket IN (CONCAT(N'totp:', @UserId), CONCAT(N'invite:', @UserId), CONCAT(N'workouts:', @UserId),
           CONCAT(N'imports:', @UserId), CONCAT(N'billing:', @UserId),
           CONCAT(N'chat:', @UserId), CONCAT(N'report:', @UserId), N'mail:' + @Email, N'forgot:' + @Email)
       OR LEFT(Bucket, LEN(N'mail:' + @Email + N':')) = N'mail:' + @Email + N':'
       OR LEFT(Bucket, LEN(N'forgot:' + @Email + N':')) = N'forgot:' + @Email + N':';
    DELETE FROM dbo.Users WHERE Id = @UserId;
    COMMIT;
END
GO

-- Rate limits (password, 2FA and mail tries, and requests per IP), kept here rather than in memory
-- so every API process counts together. One row per bucket, e.g.
-- 'login:7:203.0.113.9'; Tat is when it has every try back. Not member data, so no row-level security
IF OBJECT_ID('dbo.RateLimits', 'U') IS NULL
    CREATE TABLE dbo.RateLimits (
        Bucket NVARCHAR(300) NOT NULL PRIMARY KEY,  -- 'mail:' + an email of up to 256
        Tat DATETIME2 NOT NULL
    );
GO

IF OBJECT_ID('dbo.WaterIntake', 'U') IS NULL
    CREATE TABLE dbo.WaterIntake (
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        [Date] DATE NOT NULL,
        Ml INT NOT NULL,
        PRIMARY KEY (UserId, [Date])  -- one total per member per day
    );
GO

-- Body measurements (Account): one value a member, day and part, always in cm
IF OBJECT_ID('dbo.BodyMeasurements', 'U') IS NULL
    CREATE TABLE dbo.BodyMeasurements (
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        [Date] DATE NOT NULL,
        Part NVARCHAR(10) NOT NULL,  -- waist, chest, hips, arm or thigh
        Cm FLOAT NOT NULL,
        PRIMARY KEY (UserId, [Date], Part)
    );
GO

-- The privacy policy each member last accepted (its Last updated date, PrivacyPolicy.jsx) and when.
-- The app shows the policy again until they accept the current one
IF COL_LENGTH('dbo.Users', 'PrivacyAccepted') IS NULL
    ALTER TABLE dbo.Users ADD PrivacyAccepted DATE NULL, PrivacyAcceptedAt DATETIME2 NULL;
GO

-- The date of birth given at sign-up, held here until the email is confirmed: confirming moves it to
-- dbo.Profiles and clears it, so it's never on the profile of an inbox nobody has proved is theirs
IF COL_LENGTH('dbo.Users', 'PendingBirthDate') IS NULL
    ALTER TABLE dbo.Users ADD PendingBirthDate DATE NULL;
GO

-- 1 once the member has given a date of birth, so the app asks those who never did (they joined with
-- Apple or Google, or before sign-up asked) and only once: the date itself is on dbo.Profiles, which
-- "Delete my health data" empties
IF COL_LENGTH('dbo.Users', 'AgeChecked') IS NULL
    ALTER TABLE dbo.Users ADD AgeChecked BIT NOT NULL CONSTRAINT DF_Users_AgeChecked DEFAULT 0;
GO

-- The language picked in Account > App ("de"), which emails and notifications follow too. NULL = never
-- picked one, so English. The codes are in gym-api/src/text.rs, which checks them
IF COL_LENGTH('dbo.Users', 'Language') IS NULL
    ALTER TABLE dbo.Users ADD Language VARCHAR(5) NULL;
GO

-- Sign-ups whose email was never confirmed go after 30 days: nobody can log in to one, and the address
-- may be someone else's. Run by the API's hourly clean-up. A login, an admin or a payment means it was
-- used after all, so it stays. Rows of any other kind stop the delete (their foreign keys), which
-- undoes it all and logs an error
CREATE OR ALTER PROCEDURE dbo.ExpireSignUps
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @Gone TABLE (Id INT PRIMARY KEY);
    BEGIN TRANSACTION;
    INSERT INTO @Gone
    SELECT TOP (1000) u.Id FROM dbo.Users u WITH (UPDLOCK)
    WHERE u.EmailVerified = 0 AND u.CreatedAt < DATEADD(DAY, -30, SYSUTCDATETIME())
      AND u.IsAdmin = 0 AND u.StripeCustomerId IS NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.Events e WHERE e.UserId = u.Id AND e.Kind = 'login')
      AND NOT EXISTS (SELECT 1 FROM dbo.UserLogins l WHERE l.UserId = u.Id);
    DELETE FROM dbo.Events WHERE UserId IN (SELECT Id FROM @Gone);  -- wrong passwords tried on it
    DELETE FROM dbo.Users WHERE Id IN (SELECT Id FROM @Gone);
    COMMIT;
END
GO

-- PT coaching (KAN-28). A personal trainer: only an admin turns it on (PUT /admin/users/{id}/role)
IF COL_LENGTH('dbo.Users', 'IsCoach') IS NULL
    ALTER TABLE dbo.Users ADD IsCoach BIT NOT NULL DEFAULT 0;
GO
-- One row per invite a PT sends, kept as it becomes a link.
-- Email is who was invited (lowercased, like Users.Email); ClientId is set when they accept.
-- Status: invited -> active -> ended, or invited -> declined. EndedBy is who ended it: the client
-- ending it stops that PT inviting them again
IF OBJECT_ID('dbo.Coaching', 'U') IS NULL
    CREATE TABLE dbo.Coaching (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        CoachId INT NOT NULL REFERENCES dbo.Users(Id),
        Email NVARCHAR(256) NOT NULL,
        ClientId INT NULL REFERENCES dbo.Users(Id),
        Status VARCHAR(10) NOT NULL DEFAULT 'invited',
        EndedBy INT NULL,
        CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        AcceptedAt DATETIME2 NULL,
        EndedAt DATETIME2 NULL,
        CONSTRAINT CK_Coaching_Status CHECK (Status IN ('invited', 'active', 'declined', 'ended')),
        INDEX IX_Coaching_CoachId (CoachId),
        INDEX IX_Coaching_ClientId (ClientId),
        INDEX IX_Coaching_Email (Email)
    );
GO
-- One PT per client, and one waiting invite per PT and email, even when two requests race
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Coaching_OneActive')
    CREATE UNIQUE INDEX UX_Coaching_OneActive ON dbo.Coaching (ClientId) WHERE Status = 'active';
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Coaching_OneInvite')
    CREATE UNIQUE INDEX UX_Coaching_OneInvite ON dbo.Coaching (CoachId, Email) WHERE Status = 'invited';
GO
-- Messages between a PT and their client (messages.rs). They belong to the link, and go with it when
-- either deletes their account. FromCoach: the PT wrote it. ReadAt: when the other one first saw it.
-- SendId is the app's own id for a message, so one that is sent twice is stored once.
-- A message its writer deleted stays as a row with Body '', shown as "Message deleted"
IF OBJECT_ID('dbo.Messages', 'U') IS NULL
    CREATE TABLE dbo.Messages (
        Id INT IDENTITY(1,1) NOT NULL,
        LinkId INT NOT NULL REFERENCES dbo.Coaching(Id) ON DELETE CASCADE,
        FromCoach BIT NOT NULL,
        Body NVARCHAR(2000) NOT NULL,
        SendId VARCHAR(36) NOT NULL,
        SentAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        ReadAt DATETIME2 NULL,
        PRIMARY KEY (LinkId, Id),  -- a chat's messages side by side, in order
        CONSTRAINT UX_Messages_Send UNIQUE (LinkId, FromCoach, SendId)
    );
GO
-- 1 = its writer changed the words after sending it, which the chat says
IF COL_LENGTH('dbo.Messages', 'Edited') IS NULL
    ALTER TABLE dbo.Messages ADD Edited BIT NOT NULL DEFAULT 0;
GO
-- How many are unread, asked at each message and every 25 seconds while the app is open
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Messages_Unread')
    CREATE INDEX IX_Messages_Unread ON dbo.Messages (LinkId, FromCoach) WHERE ReadAt IS NULL;
GO
-- The browsers a member gets phone notifications on (push.rs). Endpoint is the address its maker's push
-- service gave it; P256dh and Auth seal what's sent there. SessionVersion is the member's when they
-- turned it on: once theirs moves on (a log out, a new password) nothing more is sent
IF OBJECT_ID('dbo.PushDevices', 'U') IS NULL
    CREATE TABLE dbo.PushDevices (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        SessionVersion INT NOT NULL,
        Endpoint VARCHAR(1000) COLLATE Latin1_General_BIN2 NOT NULL,  -- capitals matter in it
        P256dh VARCHAR(100) NOT NULL,
        Auth VARCHAR(30) NOT NULL,
        CONSTRAINT UX_PushDevices_Endpoint UNIQUE (Endpoint),
        INDEX IX_PushDevices_UserId (UserId)
    );
GO
-- A routine the member's PT added: it says so in the app, and doesn't use up a free member's 3
IF COL_LENGTH('dbo.Routines', 'SetByCoach') IS NULL
    ALTER TABLE dbo.Routines ADD SetByCoach BIT NOT NULL DEFAULT 0;
GO
-- Invites nobody answered, and declined ones, go after 30 days. An invite can hold the email of
-- someone who never joined, and they never agreed to us keeping it. Run by the API's hourly clean-up.
-- Unanswered includes one the PT cancelled (ended, no client). An ended link with a client stays:
-- when the client ended it, it stops that PT inviting them again
CREATE OR ALTER PROCEDURE dbo.ExpireInvites
AS
BEGIN
    SET NOCOUNT ON;
    DELETE FROM dbo.Coaching
    WHERE (Status IN ('invited', 'ended') AND ClientId IS NULL
           AND CreatedAt < DATEADD(DAY, -30, SYSUTCDATETIME()))
       OR (Status = 'declined' AND EndedAt < DATEADD(DAY, -30, SYSUTCDATETIME()));
END
GO

-- Sign-in records (logins and failed logins) older than 13 months: Admin's charts go back a year at
-- most, and the members list would otherwise read every one ever made. Each member's latest login
-- stays, for that list's Last login. Run by the API's hourly clean-up, 10000 at a time so a backlog
-- never holds the table long. Workout records stay
CREATE OR ALTER PROCEDURE dbo.PruneEvents
AS
BEGIN
    SET NOCOUNT ON;
    DELETE TOP (10000) e FROM dbo.Events e
    WHERE e.Kind IN ('login', 'login_failed') AND e.At < DATEADD(MONTH, -13, SYSUTCDATETIME())
      AND (e.Kind = 'login_failed' OR EXISTS (SELECT 1 FROM dbo.Events n
           WHERE n.UserId = e.UserId AND n.Kind = 'login' AND n.At > e.At));
END
GO

-- The id the phone made for a food, so one sent twice is stored once. NULL for foods from an app from
-- before it, and all but the first of several logged at once; the index only covers the ones that have one
IF COL_LENGTH('dbo.FoodEntries', 'ClientId') IS NULL
    ALTER TABLE dbo.FoodEntries ADD ClientId VARCHAR(36) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_FoodEntries_User_Client')
    CREATE UNIQUE INDEX UX_FoodEntries_User_Client
        ON dbo.FoodEntries (UserId, ClientId) WHERE ClientId IS NOT NULL;
GO

-- What's new and What's coming up (Admin > Overview), posted without a redeploy. The live
-- announcement is the newest one not taken down (no EndedAt). Users.SeenAnnouncement is the last one a
-- member closed, so each sees it once, on any device
IF OBJECT_ID('dbo.Announcements', 'U') IS NULL
    CREATE TABLE dbo.Announcements (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Title NVARCHAR(80) NOT NULL,
        Body NVARCHAR(500) NOT NULL,
        PostedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        EndedAt DATETIME2 NULL
    );
GO
IF COL_LENGTH('dbo.Users', 'SeenAnnouncement') IS NULL
    ALTER TABLE dbo.Users ADD SeenAnnouncement INT NULL;
GO
-- Account > Help > What's coming up, in the order they were added
IF OBJECT_ID('dbo.UpcomingFeatures', 'U') IS NULL
    CREATE TABLE dbo.UpcomingFeatures (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Title NVARCHAR(80) NOT NULL,
        Body NVARCHAR(200) NOT NULL
    );
GO
-- The workout in progress, so a member can carry on with it on another device (KAN-17). One each, as
-- the app's own JSON. Version goes up with each save. Body NULL: discarded, kept so their other
-- devices know, until the next workout takes its place
IF OBJECT_ID('dbo.WorkoutDrafts', 'U') IS NULL
    CREATE TABLE dbo.WorkoutDrafts (
        UserId INT NOT NULL PRIMARY KEY REFERENCES dbo.Users(Id),
        ClientId VARCHAR(36) NOT NULL,
        Version INT NOT NULL,
        Body NVARCHAR(MAX) NULL,
        UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
    );
GO
-- 0 = this browser said yes to reminders only, not to messages
IF COL_LENGTH('dbo.PushDevices', 'Messages') IS NULL
    ALTER TABLE dbo.PushDevices ADD Messages BIT NOT NULL DEFAULT 1;
GO
-- Reminders to train and to weigh in (reminders.rs), one row per member and kind; no row = off. Days:
-- '135' is Monday, Wednesday and Friday. AtHour is the hour in Zone, the phone's time zone. NextAt is
-- the next one, in UTC, moved on as each is sent. Lb: the phone shows weights in pounds
IF OBJECT_ID('dbo.Reminders', 'U') IS NULL
    CREATE TABLE dbo.Reminders (
        UserId INT NOT NULL REFERENCES dbo.Users(Id),
        Kind VARCHAR(5) NOT NULL,  -- train or weigh
        Days VARCHAR(7) NOT NULL,
        AtHour INT NOT NULL,
        Zone VARCHAR(50) NOT NULL,
        Lb BIT NOT NULL,
        NextAt DATETIME2 NOT NULL,
        PRIMARY KEY (UserId, Kind),
        INDEX IX_Reminders_NextAt (NextAt)
    );
GO
-- How to do each shared exercise (Plus), a step a line; NULL = none, as for members' own. Filled in by
-- exercise-steps.sql, run after this
IF COL_LENGTH('dbo.Exercises', 'Instructions') IS NULL
    ALTER TABLE dbo.Exercises ADD Instructions NVARCHAR(MAX) NULL;
GO
-- What stores each thing once when the phone never hears the answer and sends it again. Routines and
-- SavedMeals (recipes too): the id the phone made for it, as FoodEntries.ClientId. WaterIntake.LastAdd: the
-- id of the last amount added. Workouts.SaveId: the tap on Finish that saved it; another device's
-- Finish on the same workout has another, and brings the sets this one lacks
IF COL_LENGTH('dbo.Routines', 'ClientId') IS NULL
    ALTER TABLE dbo.Routines ADD ClientId VARCHAR(36) NULL;
IF COL_LENGTH('dbo.SavedMeals', 'ClientId') IS NULL
    ALTER TABLE dbo.SavedMeals ADD ClientId VARCHAR(36) NULL;
IF COL_LENGTH('dbo.WaterIntake', 'LastAdd') IS NULL
    ALTER TABLE dbo.WaterIntake ADD LastAdd VARCHAR(36) NULL;
IF COL_LENGTH('dbo.Workouts', 'SaveId') IS NULL
    ALTER TABLE dbo.Workouts ADD SaveId VARCHAR(36) NULL;
GO
-- Marketing emails (marketing.rs). MarketingOptInAt: when the member said yes, the record to show if anyone
-- asks; NULL = no. MarketingOptOuts: every address that said stop, a member's or not, and when. It outlives
-- the account, so an old list or a new sign-up can't bring the emails back
IF COL_LENGTH('dbo.Users', 'MarketingOptInAt') IS NULL
    ALTER TABLE dbo.Users ADD MarketingOptInAt DATETIME2 NULL;
IF OBJECT_ID('dbo.MarketingOptOuts', 'U') IS NULL
    CREATE TABLE dbo.MarketingOptOuts (
        Email NVARCHAR(256) NOT NULL PRIMARY KEY,
        OptedOutAt DATETIME2 NOT NULL
    );
GO
-- Emails that didn't go (missed_mail.rs), until the owner's morning email has named them, or 7 days. Held = 1:
-- the app itself held it back, to stay under the mail provider's daily limit
IF OBJECT_ID('dbo.MissedMail', 'U') IS NULL
    CREATE TABLE dbo.MissedMail (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        At DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        Email NVARCHAR(256) NOT NULL,
        Subject NVARCHAR(200) NOT NULL,
        Why NVARCHAR(300) NOT NULL,
        Held BIT NOT NULL DEFAULT 0
    );
GO
-- Each query runs on one processor core. Row-level security reads the member's tag from the connection,
-- and the API reuses connections: split over several cores, SQL Server can read the tag wrong and give wrong
-- rows (Microsoft's known issue for SESSION_CONTEXT). The API won't start without this
ALTER DATABASE SCOPED CONFIGURATION SET MAXDOP = 1;
GO
