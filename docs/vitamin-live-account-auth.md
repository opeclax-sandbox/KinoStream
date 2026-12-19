# VITAMIN.LIVE Preview account authentication

- Passwordless email OTP. First verified email creates a member account; later sign-ins resolve to the same account.
- OTP lifetime 10 minutes, single-use, maximum five attempts. New challenge invalidates older pending challenges for the same email.
- Rate limits: five requests/email/hour, fifteen requests/source-IP hash/hour, one request/email/minute.
- OTP is stored only as a SHA-256 digest salted with the server-side session secret.
- Session token is random and opaque; only its hash is stored in D1. Cookie is Secure, HttpOnly, SameSite=Lax, and lasts 30 days. Logout revokes the database session.
- Email delivery uses Resend. Required Preview-only Worker secrets: RESEND_API_KEY, AUTH_EMAIL_FROM, AUTH_SESSION_SECRET (minimum 32 characters). Never commit secret values.
- Until all three secrets are configured, GET /api/auth/status reports disabled and OTP start returns HTTP 503.
- API: GET /api/auth/status; POST /api/auth/email/start; POST /api/auth/email/verify; GET /api/auth/me; POST /api/auth/logout; PATCH /api/auth/profile; GET /api/me/membership; POST /api/creator/apply.
- User auth is separate from the existing admin cookie/session. Client cannot assign roles; new accounts are members.
- Creator applications fail closed until a real age-verification provider is configured.
- Membership reads are available to authenticated users; purchases, wallet checkout and coin issuance remain disabled.
- Preview only. No Production, DNS, payment or money movement enabled.
