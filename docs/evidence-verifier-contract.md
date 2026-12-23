# Server-side evidence verifier contract

KinoStream does not treat evidence reference strings or browser-submitted booleans as proof. Approval requests are fail-closed unless the Worker can call an independently operated evidence-verification service.

## Worker configuration

Configure these secrets/variables in the intended non-production Worker environment:

- `EVIDENCE_VERIFIER_URL`: HTTPS endpoint that implements the contract below.
- `EVIDENCE_VERIFIER_TOKEN`: bearer token used only by the Worker.

Do not put the token in browser code, repository files, build-time variables, or logs. This PR does not configure Cloudflare secrets and does not deploy an environment.

## Request

The Worker sends a server-to-server POST with `Authorization: Bearer <token>` and JSON:

```json
{
  "source_id": "catalog-source-id",
  "evidence": {
    "distribution_evidence_ref": "vault-reference",
    "age_evidence_ref": "vault-reference",
    "consent_evidence_ref": "vault-reference"
  }
}
```

The verifier must resolve each reference against its authoritative evidence store, check that the evidence belongs to this source/rights-holder, is authentic, current, and applicable, and independently verify distribution rights, adult age, and informed consent. Merely checking that strings are non-empty is not sufficient. Return no evidence contents or personal data to the Worker.

## Successful response

Return HTTP 200 only when all three checks have passed:

```json
{
  "verified": true,
  "attestation_id": "opaque-unique-attestation-id",
  "expires_at": "2030-12-31T23:59:59.000Z",
  "checks": {
    "distribution_rights": "verified",
    "age": "verified",
    "consent": "verified"
  }
}
```

The Worker validates every field and expiry, then sends the normalized attestation to the upstream admin API. The catalog parser also requires `verification_method=server_evidence_verifier` and a non-empty attestation ID. Any missing, failed, malformed, expired, or unavailable verifier response leaves the source pending.

## Failure behavior

- Missing URL/token: HTTP 503, `evidence_verifier_not_configured`.
- Verifier rejects evidence: HTTP 422.
- Verifier unavailable or malformed response: fail closed (HTTP 503/502).
- Browser-provided `*_verified` flags and `valid_until` are never authoritative.
- Approval and rights updates each require a positive server attestation.

## Child-safety handling

The catalog parser blocks explicit metadata signals for child sexual exploitation and combined minor/sexual-content indicators from public catalog output. This is a conservative metadata gate, not a classifier for video pixels/audio and not a complete incident-response system. It does not download, copy, or expose suspected material. A dedicated trusted moderation provider and an urgent human escalation queue must be integrated before claiming complete child-safety detection or escalation. Keep suspected items unavailable and preserve only the minimum lawful audit metadata.

## Operational validation

Before enabling the verifier in Preview, test positive, negative, expired, malformed, timeout, and replayed-attestation cases. Verify the upstream admin API persists the attestation and rejects direct unauthenticated writes. Never configure this service in Production as part of this PR.
