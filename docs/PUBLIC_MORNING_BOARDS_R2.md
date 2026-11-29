# Public GitHub morning boards and restricted R2 storage

The public repository runs the existing provider preflight at 6:07 and 9:07 America/Los_Angeles. Only a first-attempt schedule in the intended hour may request board projections. Push and manual runs test connectivity and archive readback without contacting a metered projection route. The November reset is not considered usable until provider responses verify quota. There is no private Git checkout, no public raw board artifact, and no automatic plan upgrade.

## Existing bucket configuration

Keep the existing R2 bucket private. Use a bucket-scoped R2 Object Read & Write S3 credential. In the public GitHub repository, open Settings → Secrets and variables → Actions. Set:

| Actions settings | Name | Value |
|---|---|---|
| Variable | MORNING_R2_ACCOUNT_ID | Cloudflare account ID, or leave unset when CLOUDFLARE_ACCOUNT_ID is already present as a repository secret |
| Variable | MORNING_R2_BUCKET | Existing restricted R2 bucket name |
| Secret | MORNING_R2_ACCESS_KEY_ID | Bucket-scoped R2 S3 access key ID |
| Secret | MORNING_R2_SECRET_ACCESS_KEY | Bucket-scoped R2 S3 secret access key |

No provider or R2 credential belongs in a commit or workflow log. Provisioning a new bucket or using a public bucket URL is not part of this setup.

The workflow checks R2 with a small synthetic object. It uses a conditional create-only slot claim to prevent replay charges and writes complete league snapshots under morning/YYYY-MM-DD/SLOT/platform/LEAGUE.json. A league receipt is only produced after a byte-for-byte readback in the same Pacific hour. Objects under morning-probes/ contain no offer data and can be expired by a bucket lifecycle rule.

## Quota and evidence

The available allowance, after existing provider reserves, is divided across the remaining scheduled slots before reset. It attempts NHL, NBA and NFL complete league boards in that order when their measured scope fits. It never truncates a league to call it complete and stops on unverified charges or changing page observation timestamps. Count completeness and original source projection IDs are verified before storing a league snapshot. Actual authenticated-app availability, unrequested alternate rungs and DFS settlement are not inferred.

A scheduled health artifact is always distinct from a successful board capture. Inspect the capture.platforms[].archiveReceipts array, not only the workflow status. Live exact board coverage remains unverified until those receipts exist for the relevant provider and slot.
