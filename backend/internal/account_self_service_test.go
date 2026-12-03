package internal

import (
	"database/sql"
	"errors"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/go-sql-driver/mysql"
	"github.com/stretchr/testify/require"
)

// ---------------------------------------------------------------------------
// Self-service account routes: PATCH /auth/profile (extended), POST
// /auth/deactivate, POST /auth/delete-account. All helpers are package-private
// (helpers_test.go) so these tests live in package internal.
// ---------------------------------------------------------------------------

func assAdminH(t *testing.T, s *Server) map[string]string {
	t.Helper()
	h := bearer(mintAccess(t, s, adminUserRow()))
	h["X-School-ID"] = "1"
	return h
}

func assExpectAdminAuth(mock sqlmock.Sqlmock) {
	mock.ExpectQuery(sqlUserByID).WithArgs(int64(2)).WillReturnRows(sqlAdminRow())
}

func assPasswordRows() *sqlmock.Rows {
	return sqlmock.NewRows([]string{"password_hash"}).AddRow(testPasswordHash)
}

// ---------------------------------------------------------------------------
// A) PATCH /api/auth/profile
// ---------------------------------------------------------------------------

func TestSelfProfileValidation(t *testing.T) {
	longName := strings.Repeat("x", maxPersonNameLen+1)
	cases := []struct {
		name string
		body string
	}{
		{"malformed json", "not-json"},
		{"empty object", `{}`},
		{"current password alone", `{"current_password":"Password123"}`},
		{"blank name", `{"name":"  "}`},
		{"overlong name", `{"name":"` + longName + `"}`},
		{"malformed email", `{"email":"not-an-email"}`},
		{"email change without password", `{"email":"new@school.id"}`},
		{"email change with blank password", `{"email":"new@school.id","current_password":"  "}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s, mock := newTestServer(t)
			app := newTestApp(t, s)
			assExpectAdminAuth(mock)
			res := doReq(t, app, "PATCH", "/api/auth/profile", tc.body, assAdminH(t, s))
			requireErrEnvelope(t, res, CodeValidation)
		})
	}
}

func TestSelfProfileEmailWrongPassword(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	assExpectAdminAuth(mock)
	mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
		WithArgs(int64(2)).WillReturnRows(assPasswordRows())

	res := jsonReq(t, app, "PATCH", "/api/auth/profile",
		map[string]any{"email": "new@school.id", "current_password": "OtherPass99"}, assAdminH(t, s))
	requireErrEnvelope(t, res, CodeInvalidCredentials)
}

func TestSelfProfileEmailMissingUser(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	assExpectAdminAuth(mock)
	mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
		WithArgs(int64(2)).WillReturnError(sql.ErrNoRows)

	res := jsonReq(t, app, "PATCH", "/api/auth/profile",
		map[string]any{"email": "new@school.id", "current_password": testPassword}, assAdminH(t, s))
	requireErrEnvelope(t, res, CodeAccountInactive)
}

func TestSelfProfileEmailTaken(t *testing.T) {
	t.Run("uniqueness check", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnRows(assPasswordRows())
		mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM users WHERE email = ? AND id <> ?)")).
			WithArgs("new@school.id", int64(2)).
			WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(1))

		res := jsonReq(t, app, "PATCH", "/api/auth/profile",
			map[string]any{"email": "new@school.id", "current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeEmailTaken)
	})

	t.Run("duplicate-key race on UPDATE", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnRows(assPasswordRows())
		mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM users WHERE email = ? AND id <> ?)")).
			WithArgs("new@school.id", int64(2)).
			WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(0))
		mock.ExpectExec(q("UPDATE users SET email = ? WHERE id = ?")).
			WithArgs("new@school.id", int64(2)).
			WillReturnError(&mysql.MySQLError{Number: 1062, Message: "Duplicate entry"})

		res := jsonReq(t, app, "PATCH", "/api/auth/profile",
			map[string]any{"email": "new@school.id", "current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeEmailTaken)
	})
}

func TestSelfProfileDBFaults(t *testing.T) {
	t.Run("password lookup", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnError(errors.New("users down"))

		res := jsonReq(t, app, "PATCH", "/api/auth/profile",
			map[string]any{"email": "new@school.id", "current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeDBUnavailable)
	})

	t.Run("uniqueness check", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnRows(assPasswordRows())
		mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM users WHERE email = ? AND id <> ?)")).
			WithArgs("new@school.id", int64(2)).WillReturnError(errors.New("users down"))

		res := jsonReq(t, app, "PATCH", "/api/auth/profile",
			map[string]any{"email": "new@school.id", "current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeDBUnavailable)
	})
}

func TestSelfProfileSuccess(t *testing.T) {
	t.Run("name and email in one UPDATE", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnRows(assPasswordRows())
		mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM users WHERE email = ? AND id <> ?)")).
			WithArgs("new@school.id", int64(2)).
			WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(0))
		mock.ExpectExec(q("UPDATE users SET name = ?, email = ? WHERE id = ?")).
			WithArgs("Nama Baru", "new@school.id", int64(2)).
			WillReturnResult(sqlmock.NewResult(0, 1))

		res := jsonReq(t, app, "PATCH", "/api/auth/profile",
			map[string]any{"name": " Nama Baru ", "email": " NEW@SCHOOL.ID ", "current_password": testPassword},
			assAdminH(t, s))
		user := requireDataEnvelope(t, res).(map[string]any)["user"].(map[string]any)
		require.Equal(t, "Nama Baru", user["name"])
		require.Equal(t, "new@school.id", user["email"])
	})

	t.Run("unchanged email skips password and uniqueness checks", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectExec(q("UPDATE users SET email = ? WHERE id = ?")).
			WithArgs("admin@school.id", int64(2)).
			WillReturnResult(sqlmock.NewResult(0, 1))

		res := jsonReq(t, app, "PATCH", "/api/auth/profile",
			map[string]any{"email": " ADMIN@SCHOOL.ID "}, assAdminH(t, s))
		user := requireDataEnvelope(t, res).(map[string]any)["user"].(map[string]any)
		require.Equal(t, "admin@school.id", user["email"])
	})

	t.Run("SA may edit its own profile", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		mock.ExpectQuery(sqlUserByID).WithArgs(int64(1)).WillReturnRows(sqlSARow())
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(1)).WillReturnRows(assPasswordRows())
		mock.ExpectQuery(q("SELECT EXISTS(SELECT 1 FROM users WHERE email = ? AND id <> ?)")).
			WithArgs("sa2@kidversa.id", int64(1)).
			WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(0))
		mock.ExpectExec(q("UPDATE users SET name = ?, email = ? WHERE id = ?")).
			WithArgs("Super Baru", "sa2@kidversa.id", int64(1)).
			WillReturnResult(sqlmock.NewResult(0, 1))

		res := jsonReq(t, app, "PATCH", "/api/auth/profile",
			map[string]any{"name": "Super Baru", "email": "sa2@kidversa.id", "current_password": testPassword},
			bearer(mintAccess(t, s, saUserRow())))
		user := requireDataEnvelope(t, res).(map[string]any)["user"].(map[string]any)
		require.Equal(t, "Super Baru", user["name"])
		require.Equal(t, "sa2@kidversa.id", user["email"])
		require.Nil(t, user["school_id"])
	})
}

// ---------------------------------------------------------------------------
// B) POST /api/auth/deactivate
// ---------------------------------------------------------------------------

func TestSelfDeactivateValidation(t *testing.T) {
	cases := []struct {
		name string
		body string
	}{
		{"malformed json", "not-json"},
		{"missing password", `{}`},
		{"blank password", `{"current_password":"  "}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s, mock := newTestServer(t)
			app := newTestApp(t, s)
			assExpectAdminAuth(mock)
			res := doReq(t, app, "POST", "/api/auth/deactivate", tc.body, assAdminH(t, s))
			requireErrEnvelope(t, res, CodeValidation)
		})
	}
}

func TestSelfDeactivateSARejected(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	mock.ExpectQuery(sqlUserByID).WithArgs(int64(1)).WillReturnRows(sqlSARow())

	res := jsonReq(t, app, "POST", "/api/auth/deactivate",
		map[string]any{"current_password": testPassword}, bearer(mintAccess(t, s, saUserRow())))
	requireErrEnvelope(t, res, CodeForbiddenRole)
}

func TestSelfDeactivateWrongPassword(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	assExpectAdminAuth(mock)
	mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
		WithArgs(int64(2)).WillReturnRows(assPasswordRows())

	res := jsonReq(t, app, "POST", "/api/auth/deactivate",
		map[string]any{"current_password": "OtherPass99"}, assAdminH(t, s))
	requireErrEnvelope(t, res, CodeInvalidCredentials)
}

func TestSelfDeactivateMissingUser(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	assExpectAdminAuth(mock)
	mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
		WithArgs(int64(2)).WillReturnError(sql.ErrNoRows)

	res := jsonReq(t, app, "POST", "/api/auth/deactivate",
		map[string]any{"current_password": testPassword}, assAdminH(t, s))
	requireErrEnvelope(t, res, CodeAccountInactive)
}

func TestSelfDeactivateDBFaults(t *testing.T) {
	t.Run("password lookup", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnError(errors.New("users down"))

		res := jsonReq(t, app, "POST", "/api/auth/deactivate",
			map[string]any{"current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeDBUnavailable)
	})

	t.Run("deactivate update", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnRows(assPasswordRows())
		mock.ExpectBegin()
		mock.ExpectExec(q("UPDATE users SET is_active = FALSE WHERE id = ?")).
			WithArgs(int64(2)).WillReturnError(errors.New("users down"))
		mock.ExpectRollback()

		res := jsonReq(t, app, "POST", "/api/auth/deactivate",
			map[string]any{"current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeDBUnavailable)
	})

	t.Run("revoke update", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnRows(assPasswordRows())
		mock.ExpectBegin()
		mock.ExpectExec(q("UPDATE users SET is_active = FALSE WHERE id = ?")).
			WithArgs(int64(2)).WillReturnResult(sqlmock.NewResult(0, 1))
		mock.ExpectExec(q("UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL")).
			WithArgs(int64(2)).WillReturnError(errors.New("tokens down"))
		mock.ExpectRollback()

		res := jsonReq(t, app, "POST", "/api/auth/deactivate",
			map[string]any{"current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeDBUnavailable)
	})
}

func TestSelfDeactivateSuccess(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	spy := frameSpy(s, 1)
	defer s.unsubscribe(spy)

	assExpectAdminAuth(mock)
	mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
		WithArgs(int64(2)).WillReturnRows(assPasswordRows())
	mock.ExpectBegin()
	mock.ExpectExec(q("UPDATE users SET is_active = FALSE WHERE id = ?")).
		WithArgs(int64(2)).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec(q("UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL")).
		WithArgs(int64(2)).WillReturnResult(sqlmock.NewResult(0, 3))
	mock.ExpectCommit()

	res := jsonReq(t, app, "POST", "/api/auth/deactivate",
		map[string]any{"current_password": testPassword}, assAdminH(t, s))
	data := requireDataEnvelope(t, res).(map[string]any)
	require.Equal(t, true, data["deactivated"])

	f := takeFrame(t, spy)
	require.Equal(t, "user.changed", f.Entity)
	require.Equal(t, "updated", f.Action)
	require.Equal(t, int64(2), f.EntityID)
	requireNoFrame(t, spy)
}

// ---------------------------------------------------------------------------
// C) POST /api/auth/delete-account
// ---------------------------------------------------------------------------

func TestSelfDeleteValidation(t *testing.T) {
	cases := []struct {
		name string
		body string
	}{
		{"malformed json", "not-json"},
		{"missing password", `{}`},
		{"blank password", `{"current_password":"  "}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s, mock := newTestServer(t)
			app := newTestApp(t, s)
			assExpectAdminAuth(mock)
			res := doReq(t, app, "POST", "/api/auth/delete-account", tc.body, assAdminH(t, s))
			requireErrEnvelope(t, res, CodeValidation)
		})
	}
}

func TestSelfDeleteSARejected(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	mock.ExpectQuery(sqlUserByID).WithArgs(int64(1)).WillReturnRows(sqlSARow())

	res := jsonReq(t, app, "POST", "/api/auth/delete-account",
		map[string]any{"current_password": testPassword}, bearer(mintAccess(t, s, saUserRow())))
	requireErrEnvelope(t, res, CodeForbiddenRole)
}

func TestSelfDeleteWrongPassword(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	assExpectAdminAuth(mock)
	mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
		WithArgs(int64(2)).WillReturnRows(assPasswordRows())

	res := jsonReq(t, app, "POST", "/api/auth/delete-account",
		map[string]any{"current_password": "OtherPass99"}, assAdminH(t, s))
	requireErrEnvelope(t, res, CodeInvalidCredentials)
}

func TestSelfDeleteMissingUser(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	assExpectAdminAuth(mock)
	mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
		WithArgs(int64(2)).WillReturnError(sql.ErrNoRows)

	res := jsonReq(t, app, "POST", "/api/auth/delete-account",
		map[string]any{"current_password": testPassword}, assAdminH(t, s))
	requireErrEnvelope(t, res, CodeAccountInactive)
}

func TestSelfDeleteOwnsOpenGroupsIsHasOpenGroups(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	assExpectAdminAuth(mock)
	mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
		WithArgs(int64(2)).WillReturnRows(assPasswordRows())
	mock.ExpectQuery(sqlOpenGroups).WithArgs(int64(2)).
		WillReturnRows(sqlmock.NewRows([]string{"gid", "sid", "sname"}).
			AddRow(10, 5, "Sesi A").
			AddRow(12, 6, "Sesi B"))
	// No ExpectBegin: the gate answers before any Tx starts.

	res := jsonReq(t, app, "POST", "/api/auth/delete-account",
		map[string]any{"current_password": testPassword}, assAdminH(t, s))
	errObj := requireErrEnvelope(t, res, CodeHasOpenGroups)
	require.Equal(t, MsgHasOpenGroups, errObj["message"])
	groups, ok := errObj["groups"].([]any)
	require.Truef(t, ok, "E31 ships the offending groups: %s", res.body)
	require.Len(t, groups, 2)
	require.Equal(t,
		map[string]any{"gid": float64(10), "session_id": float64(5), "session_name": "Sesi A"},
		groups[0])
	require.Equal(t,
		map[string]any{"gid": float64(12), "session_id": float64(6), "session_name": "Sesi B"},
		groups[1])
}

func TestSelfDeleteDBFaults(t *testing.T) {
	t.Run("password lookup", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnError(errors.New("users down"))

		res := jsonReq(t, app, "POST", "/api/auth/delete-account",
			map[string]any{"current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeDBUnavailable)
	})

	t.Run("open groups query", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnRows(assPasswordRows())
		mock.ExpectQuery(sqlOpenGroups).WithArgs(int64(2)).WillReturnError(errors.New("groups down"))

		res := jsonReq(t, app, "POST", "/api/auth/delete-account",
			map[string]any{"current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeDBUnavailable)
	})

	t.Run("delete refresh rows", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnRows(assPasswordRows())
		mock.ExpectQuery(sqlOpenGroups).WithArgs(int64(2)).
			WillReturnRows(sqlmock.NewRows([]string{"gid", "sid", "sname"}))
		mock.ExpectBegin()
		mock.ExpectExec(q("DELETE FROM refresh_tokens WHERE user_id = ? AND impersonated_by IS NULL")).
			WithArgs(int64(2)).WillReturnError(errors.New("tokens down"))
		mock.ExpectRollback()

		res := jsonReq(t, app, "POST", "/api/auth/delete-account",
			map[string]any{"current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeDBUnavailable)
	})

	t.Run("delete user row", func(t *testing.T) {
		s, mock := newTestServer(t)
		app := newTestApp(t, s)
		assExpectAdminAuth(mock)
		mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnRows(assPasswordRows())
		mock.ExpectQuery(sqlOpenGroups).WithArgs(int64(2)).
			WillReturnRows(sqlmock.NewRows([]string{"gid", "sid", "sname"}))
		mock.ExpectBegin()
		mock.ExpectExec(q("DELETE FROM refresh_tokens WHERE user_id = ? AND impersonated_by IS NULL")).
			WithArgs(int64(2)).WillReturnResult(sqlmock.NewResult(0, 2))
		mock.ExpectExec(q("DELETE FROM reset_tokens WHERE user_id = ? AND source = 'SELF'")).
			WithArgs(int64(2)).WillReturnResult(sqlmock.NewResult(0, 1))
		mock.ExpectExec(q("DELETE FROM users WHERE id = ?")).
			WithArgs(int64(2)).WillReturnError(errors.New("users down"))
		mock.ExpectRollback()

		res := jsonReq(t, app, "POST", "/api/auth/delete-account",
			map[string]any{"current_password": testPassword}, assAdminH(t, s))
		requireErrEnvelope(t, res, CodeDBUnavailable)
	})
}

func TestSelfDeleteSuccess(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	spy := frameSpy(s, 1)
	defer s.unsubscribe(spy)

	assExpectAdminAuth(mock)
	mock.ExpectQuery(q("SELECT password_hash FROM users WHERE id = ?")).
		WithArgs(int64(2)).WillReturnRows(assPasswordRows())
	mock.ExpectQuery(sqlOpenGroups).WithArgs(int64(2)).
		WillReturnRows(sqlmock.NewRows([]string{"gid", "sid", "sname"}))
	mock.ExpectBegin()
	mock.ExpectExec(q("DELETE FROM refresh_tokens WHERE user_id = ? AND impersonated_by IS NULL")).
		WithArgs(int64(2)).WillReturnResult(sqlmock.NewResult(0, 2))
	mock.ExpectExec(q("DELETE FROM reset_tokens WHERE user_id = ? AND source = 'SELF'")).
		WithArgs(int64(2)).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec(q("DELETE FROM users WHERE id = ?")).
		WithArgs(int64(2)).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectCommit()

	res := jsonReq(t, app, "POST", "/api/auth/delete-account",
		map[string]any{"current_password": testPassword}, assAdminH(t, s))
	data := requireDataEnvelope(t, res).(map[string]any)
	require.Equal(t, true, data["deleted"])

	f := takeFrame(t, spy)
	require.Equal(t, "user.changed", f.Entity)
	require.Equal(t, "deleted", f.Action)
	require.Equal(t, int64(2), f.EntityID)
	requireNoFrame(t, spy)
}
