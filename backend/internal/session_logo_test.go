package internal

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/stretchr/testify/require"
)

const logoHex32 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

// TestValidSessionLogoPath: the create payload echoes the upload response;
// only a path this server could have stored for THIS school may reach the
// sessions row (no traversal, no cross-school references, no foreign files).
func TestValidSessionLogoPath(t *testing.T) {
	valid := "1/session-logos/" + logoHex32 + ".png"
	for _, tc := range []struct {
		name   string
		path   string
		school int64
		want   bool
	}{
		{"storeImage png", valid, 1, true},
		{"jpeg and uppercase-free hex", "1/session-logos/" + logoHex32 + ".JPEG", 1, true},
		{"wrong school", valid, 2, false},
		{"traversal", "1/session-logos/../" + logoHex32 + ".png", 1, false},
		{"absolute", "/1/session-logos/" + logoHex32 + ".png", 1, false},
		{"backslash", `1\session-logos\` + logoHex32 + ".png", 1, false},
		{"different directory", "1/avatars/" + logoHex32 + ".png", 1, false},
		{"bad extension", "1/session-logos/" + logoHex32 + ".webp", 1, false},
		{"short name", "1/session-logos/abc.png", 1, false},
		{"non-hex name", "1/session-logos/" + strings.Repeat("z", 32) + ".png", 1, false},
		{"too long", "1/session-logos/" + logoHex32 + ".png?x=" + strings.Repeat("y", 600), 1, false},
		{"empty", "", 1, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			require.Equal(t, tc.want, validSessionLogoPath(tc.path, tc.school))
		})
	}
}

// TestSessionLogoUploadStoresPath: the pre-create upload writes under the
// caller's school and returns a RELATIVE path; the janitor keeps referenced
// files and the report turns the path into an /uploads URL.
func TestSessionLogoUploadStoresPath(t *testing.T) {
	s, mock := newTestServer(t)
	app := newTestApp(t, s)
	h := uploadHeaders(t, s)

	expectAdminAuth(mock)
	mock.ExpectExec(q("DELETE FROM idempotency_keys")).
		WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectExec(q("INSERT INTO idempotency_keys")).
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec(q("UPDATE idempotency_keys SET response = ?")).
		WithArgs(sqlmock.AnyArg(), int64(1), "POST /api/sessions/logo", "photo-upload-1").
		WillReturnResult(sqlmock.NewResult(0, 1))

	res := doMP(t, app, "POST", "/api/sessions/logo", nil,
		map[string]string{"file": string(framesPNG)}, h)
	data := requireDataEnvelope(t, res).(map[string]any)
	rel := data["path"].(string)
	require.True(t, validSessionLogoPath(rel, 1), "stored path: %s", rel)
	_, err := os.Stat(filepath.Join(s.upload, filepath.FromSlash(rel)))
	require.NoError(t, err, "the returned path must name a durable stored file")
}
