# Manual Admin moderation and attestation

The Preview deployment no longer requires an external evidence-verifier service. The former `EVIDENCE_VERIFIER_URL` and `EVIDENCE_VERIFIER_TOKEN` contract is deprecated for this workflow.

## Approval process

An authenticated Admin must review each video individually and explicitly attest all four checks:

- Distribution rights have been reviewed and are considered valid for publication.
- Every person appearing in the video has been confirmed to be an adult.
- Applicable informed consent has been reviewed.
- The video has been reviewed for content-safety concerns.

These are human administrative attestations, not independent verification. The Worker records the authenticated KinoStream Admin identity, timestamp, per-video checks, decision reason, upstream response status, and completion state in the isolated Preview D1 table `admin_review_audit`.

## Bulk review

Bulk approval is available only for records where all four checks were individually selected for that specific video. Incomplete selections remain pending. The Worker rejects approval requests missing any required attestation. Every rights update and review decision creates an audit entry.

## Public catalog gate

A manually attested video is eligible for the public VOD catalog only after the upstream API has persisted the approval and rights/publication status, and the Worker can read back the manual attestation, audit ID, reviewer, timestamp, all four checks, and safety status. A missing or malformed attestation remains unavailable for public listing and playback.

## Safety limitations

Manual review is not an automated classifier and does not establish that the underlying source material is lawful or authentic. Explicit child-safety risk signals remain blocked at import. Any suspected child sexual exploitation or other severe safety concern must remain unavailable and be escalated through the appropriate lawful process. Do not treat a checkbox as a substitute for inspecting the actual video and its supporting records.

## Deployment

The Preview workflow applies the audit migration to the dedicated Preview D1 database and deploys only the `kinostream-preview` Worker. The Production workflow and Production secrets are not changed by this Preview implementation.
