# How do I get a bucket?

An event may keep the files people upload (screen pictures, photos, receipts) in its own S3-compatible bucket instead of on the platform's disk. Any provider that speaks the S3 API will do. These steps are the same everywhere; only the names of the buttons differ.

## The steps

1. Sign up with an S3-compatible storage provider, or use the account your organisation already has.
2. Create a bucket for the event. Keep it private: the platform reads the files for you, so nobody needs to reach the bucket from the internet.
3. Create an access key that may only use that bucket: reading, writing and deleting objects in it, nothing else.
4. Copy these into the Storage section of the Event page: the endpoint (an `https://` address), the region, the bucket's name, the access key ID and the secret key. A folder in the bucket is optional.
5. Press **Test connection**. The platform writes a small test file, reads it back and deletes it. When the test passes, press **Save**.

The secret key is shown only once by most providers, so copy it before you close the page. The platform keeps it sealed and never shows it again.

## Providers

For example (in no order, and not a recommendation):

- Cloudflare R2: the region is `auto`.
- Backblaze B2: use the S3 endpoint and the bucket's region from the bucket's details.
- Hetzner Object Storage.
- UpCloud Managed Object Storage.
- AWS S3: turn off **Path-style addresses** for a bucket on AWS.

A self-hosted MinIO or Garage needs **Path-style addresses** turned on. Ask the platform's administrator to set up a bucket on the venue's own network: the Event page accepts only a public `https://` address.

## What to know

- New files go to the bucket a moment after they are uploaded. Until then, and whenever the bucket cannot be reached, they wait on the platform and are tried again. Nothing is lost, but the event's platform space still limits how much can wait.
- Files in the event's bucket are outside the platform's backup. The bucket is the event's own, and so are its copies.
- A change of bucket applies to new files only. Files already in the old bucket stay there.
