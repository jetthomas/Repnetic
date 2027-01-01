-- Run once, connected as your ADMIN user (not gym_app), after schema.sql.
-- Replace the password with the output of: openssl rand -base64 24
-- Change Repnetic if your DB_NAME differs.

-- A login that can only read/write the app's tables
CREATE LOGIN gym_app WITH PASSWORD = '<a long random password>';
GO
USE Repnetic;
GO
CREATE USER gym_app FOR LOGIN gym_app;
-- No DELETE on Users: deactivating sets Active = 0, and deleting goes through dbo.DeleteMember (below)
GRANT SELECT, INSERT, UPDATE ON dbo.Users TO gym_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.Workouts TO gym_app;
GRANT SELECT, INSERT ON dbo.Events TO gym_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.RecoveryCodes TO gym_app;
GO

-- Row-level security on dbo.Workouts
CREATE SCHEMA Security;
GO
-- Returns a row (= allowed) only when the workout belongs to the connection's user
CREATE FUNCTION Security.fn_workout_owner(@UserId INT)
    RETURNS TABLE
    WITH SCHEMABINDING
AS
    RETURN SELECT 1 AS allowed
    WHERE @UserId = CAST(SESSION_CONTEXT(N'UserId') AS INT);
GO
CREATE SECURITY POLICY Security.WorkoutPolicy
    ADD FILTER PREDICATE Security.fn_workout_owner(UserId) ON dbo.Workouts,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.Workouts AFTER INSERT,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.Workouts AFTER UPDATE
    WITH (STATE = ON);
GO

-- A workout's exercises and sets; no row-level security, because every query reaches them
-- through a workout that was already checked as the member's own
GRANT SELECT, INSERT, DELETE ON dbo.WorkoutExercises TO gym_app;
GRANT SELECT, INSERT, DELETE ON dbo.Sets TO gym_app;
GO

-- Exercise library: one shared list. Every member reads it; only admins change it,
-- which the API enforces (AdminUser), so there's no row-level security here
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.Exercises TO gym_app;
GRANT SELECT, INSERT, DELETE ON dbo.ExerciseMuscles TO gym_app;
GO

-- Calories: the member's own health data
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.Profiles TO gym_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.BodyWeights TO gym_app;
GRANT SELECT, INSERT, DELETE ON dbo.FoodEntries TO gym_app;
GO
-- The same owner check as workouts: a connection only sees its own member's rows
ALTER SECURITY POLICY Security.WorkoutPolicy
    ADD FILTER PREDICATE Security.fn_workout_owner(UserId) ON dbo.Profiles,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.Profiles AFTER INSERT,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.Profiles AFTER UPDATE,
    ADD FILTER PREDICATE Security.fn_workout_owner(UserId) ON dbo.BodyWeights,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.BodyWeights AFTER INSERT,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.BodyWeights AFTER UPDATE,
    ADD FILTER PREDICATE Security.fn_workout_owner(UserId) ON dbo.FoodEntries,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.FoodEntries AFTER INSERT;
GO

-- Repnetic Plus: the shared barcode cache (Users already has SELECT, INSERT, UPDATE above)
GRANT SELECT, INSERT ON dbo.BarcodeFoods TO gym_app;
GO

-- Calories: editing a logged food (PUT /me/food/{id}). Already set up? Run just this part:
-- the UPDATE right, and the same owner check as Profiles and BodyWeights
GRANT UPDATE ON dbo.FoodEntries TO gym_app;
GO
ALTER SECURITY POLICY Security.WorkoutPolicy
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.FoodEntries AFTER UPDATE;
GO

-- Deleting an account. Already set up? Run just this part, after schema.sql has made the procedure.
-- An EXECUTE right, not DELETE on Users or Events: the procedure owns those deletes (ownership
-- chaining), and only for the member the connection is tagged with
GRANT EXECUTE ON dbo.DeleteMember TO gym_app;
GO


-- Routines. Already set up? Run just this part, after schema.sql has made the tables.
-- The member's own, so the same owner check as workouts; their exercises are reached through a
-- routine already checked as the member's, like a workout's exercises and sets
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.Routines TO gym_app;
GRANT SELECT, INSERT, DELETE ON dbo.RoutineExercises TO gym_app;
GO
ALTER SECURITY POLICY Security.WorkoutPolicy
    ADD FILTER PREDICATE Security.fn_workout_owner(UserId) ON dbo.Routines,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.Routines AFTER INSERT,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.Routines AFTER UPDATE;
GO

-- Saved meals. Already set up? Run just this part, after schema.sql has made the tables.
-- The member's own, so the same owner check as routines; their foods are reached through a
-- saved meal already checked as the member's, like a routine's exercises
GRANT SELECT, INSERT, DELETE ON dbo.SavedMeals TO gym_app;
GRANT SELECT, INSERT, DELETE ON dbo.SavedMealFoods TO gym_app;
GO
ALTER SECURITY POLICY Security.WorkoutPolicy
    ADD FILTER PREDICATE Security.fn_workout_owner(UserId) ON dbo.SavedMeals,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.SavedMeals AFTER INSERT;
GO

-- Rate limits. Already set up? Run just this part, after schema.sql has made the table.
-- DELETE is for the hourly cleanup of rows whose tries are all back
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.RateLimits TO gym_app;
GO

-- Sign in with Apple or Google. Already set up? Run just this part, after schema.sql has made the table.
-- No row-level security: signing in reads it before anyone is signed in, as with Users. No DELETE:
-- the rows go with the account, through dbo.DeleteMember
USE Repnetic;
GO
GRANT SELECT, INSERT ON dbo.UserLogins TO gym_app;
GO

-- Lets the API see the row-level security rules above, to check at start-up that none is missing
-- (main.rs, rls_rules). Seeing them doesn't let it change or switch off the policy.
-- Already set up? Run just this part; with a live Stripe key the API won't start without it
GRANT VIEW DEFINITION ON OBJECT::Security.WorkoutPolicy TO gym_app;
GO

-- Water (Calories screen). Already set up? Run just this part, after schema.sql has made the table,
-- then the VIEW DEFINITION part above isn't needed again
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.WaterIntake TO gym_app;
GO
ALTER SECURITY POLICY Security.WorkoutPolicy
    ADD FILTER PREDICATE Security.fn_workout_owner(UserId) ON dbo.WaterIntake,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.WaterIntake AFTER INSERT,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.WaterIntake AFTER UPDATE;
GO

-- Recipes: editing one (PUT /me/recipes/{id}). Already set up? Run just this part: the same owner
-- check as routines, so a recipe can't be moved to another member, then the UPDATE right. The right
-- is given only once the check is in, so a failed check can't leave gym_app free to change UserId
ALTER SECURITY POLICY Security.WorkoutPolicy
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.SavedMeals AFTER UPDATE;
GO
IF EXISTS (SELECT 1 FROM sys.security_predicates
           WHERE target_object_id = OBJECT_ID('dbo.SavedMeals') AND operation_desc = 'AFTER UPDATE')
    GRANT UPDATE ON dbo.SavedMeals TO gym_app;
GO

-- Body measurements (Account). Already set up? Run just this part, after schema.sql has made
-- the table
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.BodyMeasurements TO gym_app;
GO
ALTER SECURITY POLICY Security.WorkoutPolicy
    ADD FILTER PREDICATE Security.fn_workout_owner(UserId) ON dbo.BodyMeasurements,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.BodyMeasurements AFTER INSERT,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.BodyMeasurements AFTER UPDATE;
GO

-- PT coaching (KAN-28). Already set up? Run just this part, after schema.sql has made the table and
-- dbo.ExpireInvites. No row-level security: each row belongs to two members (the PT and the client),
-- and a PT's link is checked before the connection is tagged with the client. The API's WHERE clauses
-- do it, as for UserLogins. No DELETE: the rows go with an account (dbo.DeleteMember), and old
-- invites through dbo.ExpireInvites
GRANT SELECT, INSERT, UPDATE ON dbo.Coaching TO gym_app;
GRANT EXECUTE ON dbo.ExpireInvites TO gym_app;
GO

-- PT messages. Already set up? Run just this part, after schema.sql has made the table. No row-level
-- security, as for dbo.Coaching: each message belongs to two members, and the API checks the link
-- first (messages.rs). DELETE is for a client clearing a chat once the coaching has ended
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.Messages TO gym_app;
GO

-- Phone notifications. Already set up? Run just this part, after schema.sql has made the table. No
-- row-level security: a browser that changes hands moves from one member to the next, and a message is
-- announced by the one who sent it. The API's WHERE clauses do it (push.rs), as for UserLogins
GRANT SELECT, INSERT, DELETE ON dbo.PushDevices TO gym_app;
GO

-- Old sign-in records. Already set up? Run just this part, after schema.sql has made dbo.PruneEvents.
-- An EXECUTE right, not DELETE on Events, as for dbo.DeleteMember
GRANT EXECUTE ON dbo.PruneEvents TO gym_app;
GO

-- Sign-ups never confirmed. Already set up? Run just this part, after schema.sql has made
-- dbo.ExpireSignUps. An EXECUTE right, not DELETE on Users, as for dbo.DeleteMember
GRANT EXECUTE ON dbo.ExpireSignUps TO gym_app;
GO

-- What's new and What's coming up. Already set up? Run just this part, after schema.sql has made the
-- tables. Not member data (every member reads the same rows), so no row-level security; only admins
-- change them, which the API enforces (AdminUser), as for the exercise library. No DELETE on
-- Announcements: taking one down sets EndedAt
GRANT SELECT, INSERT, UPDATE ON dbo.Announcements TO gym_app;
GRANT SELECT, INSERT, DELETE ON dbo.UpcomingFeatures TO gym_app;
GO

-- The workout in progress. Already set up? Run just this part, after schema.sql has made the table
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.WorkoutDrafts TO gym_app;
GO
ALTER SECURITY POLICY Security.WorkoutPolicy
    ADD FILTER PREDICATE Security.fn_workout_owner(UserId) ON dbo.WorkoutDrafts,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.WorkoutDrafts AFTER INSERT,
    ADD BLOCK PREDICATE Security.fn_workout_owner(UserId) ON dbo.WorkoutDrafts AFTER UPDATE;
GO

-- Reminders. Already set up? Run just this part, after schema.sql has made the table. No row-level
-- security: the API looks each minute for whichever members' are due (reminders.rs), and its WHERE
-- clauses keep each member to their own, as for dbo.PushDevices
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.Reminders TO gym_app;
GO

-- Marketing emails. Already set up? Run just this part, after schema.sql has made the table. No row-level
-- security: anyone may ask us to stop without an account, and only admins read it (AdminUser). No DELETE:
-- a stop stays on record
GRANT SELECT, INSERT, UPDATE ON dbo.MarketingOptOuts TO gym_app;
GO

-- Emails that didn't go. Already set up? Run just this part, after schema.sql has made the table. No row-level
-- security: only the API itself writes and reads it, never a member
GRANT SELECT, INSERT, DELETE ON dbo.MissedMail TO gym_app;
GO
