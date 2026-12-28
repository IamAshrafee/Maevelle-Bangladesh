# Maevelle deployment

For a production release to `maevelle.bd`, use the [deployment
workflow](../../infrastructure/production/DEPLOY.md) and the [production
runbook](../../infrastructure/production/README.md). CircleCI validates
Checkout and application images. Operators release the verified build to the
isolated Maevelle services on the shared VPS.

Earlier product reports may cite a VPS staging workflow. That workflow was
retired. Its former procedures are available in this file's Git history.
