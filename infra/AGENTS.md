# Cloud infrastructure

Keep reusable Cloud deployment code in this repository. The [Terraform self-hosting guide](terraform/README.md) leads to the shared GKE and DigitalOcean modules, deployment examples, and the application chart.

Use Terraform to provision and update Cloud deployments. Terraform owns Helm installs and upgrades. Use Helm for chart packaging, linting, and render verification. The local Compose files and container tooling support local development and service tests.

The [hosted overlay](https://github.com/pufflyai/prompt-studio-cloud) owns hosted projects, regions, state backends, DNS, secret references, capacity settings, and image pins. Land reusable changes here first, then update the overlay's pin to the merged revision. Keep production-specific inputs in the overlay.
