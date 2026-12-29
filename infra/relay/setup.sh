#!/bin/sh
# Starts a self-hosted Prompt Studio Cloud from the files in this folder.
# Usage: ./setup.sh <release version>, for example ./setup.sh 0.54.0
# Running it again keeps every value that .env already has.
set -eu
cd "$(dirname "$0")"

version="${1:-}"
[ -f .env ] || { echo "Copy .env.example to .env and fill in your domains and sign-in provider first." >&2; exit 1; }
chmod 600 .env

value() { sed -n "s/^$1=//p" .env | tail -n 1; }
missing() { case "$(value "$1")" in "" | *REPLACE*) return 0 ;; *) return 1 ;; esac; }
save() {
  grep -v "^$1=" .env > .env.next || true
  printf '%s=%s\n' "$1" "$2" >> .env.next
  chmod 600 .env.next
  mv .env.next .env
}

for name in RELAY_DOMAIN MANAGER_DOMAIN; do
  case "$(value "$name")" in
    "" | *REPLACE* | *.example.com) echo "Set $name in .env." >&2; exit 1 ;;
  esac
done
case "$(value SIGN_IN_ALLOWLIST)" in
  *@example.org*) echo "Set SIGN_IN_ALLOWLIST in .env to the people who can sign in." >&2; exit 1 ;;
esac
for provider in GOOGLE MICROSOFT GITHUB; do
  for field in CLIENT_ID CLIENT_SECRET; do
    case "$(value "${provider}_$field")" in
      *REPLACE*) echo "Set ${provider}_$field in .env, or remove both ${provider} lines." >&2; exit 1 ;;
    esac
  done
done

for service in relay account-manager; do
  name=RELAY_IMAGE
  [ "$service" = relay ] || name=MANAGER_IMAGE
  missing "$name" || continue
  [ -n "$version" ] || { echo "Pass the release version to install, for example ./setup.sh 0.54.0" >&2; exit 1; }
  image="ghcr.io/pufflyai/prompt-studio/$service"
  digest="$(docker buildx imagetools inspect "$image:$version" --format '{{.Manifest.Digest}}')"
  save "$name" "$image@$digest"
done

for name in RELAY_DB_PASSWORD MANAGER_DB_PASSWORD S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY BETTER_AUTH_SECRET; do
  if missing "$name"; then save "$name" "$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"; fi
done

docker compose up -d --wait relay-db manager-db objects
docker compose --profile setup run --rm bucket
docker compose up -d --wait manager

# The relay accepts access tokens signed by this account manager only.
keys="$(docker compose exec -T manager bun -e "console.log(await (await fetch('http://localhost:8443/api/auth/jwks')).text())")"
save RELAY_ACCESS_TRUST "{\"issuer\":\"https://$(value MANAGER_DOMAIN)\",\"audience\":\"https://$(value RELAY_DOMAIN)\",\"jwks\":$keys}"

docker compose up -d --wait
echo "Ready. On each computer, run: pst login --manager https://$(value MANAGER_DOMAIN)"
