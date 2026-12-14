mock_provider "helm" {}
variables {
  release = {
    name      = "cloud"
    namespace = "team"
    chart     = "fixture"
    values = [jsonencode({
      workspaces = { allowLaunch = true, image = "registry.invalid/gateway@sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }
      pocketcoder = {
        extraEnv   = [{ name = "POCKETCODER_PUBLIC_VIEWS", value = jsonencode({ origin = "https://views.example.test" }) }]
        templates  = { files = { "dev.json" = { metadata = { name = "dev" } } } }
        principals = { config = { principals = [{ name = "gateway", templates = ["dev"] }, { name = "other", templates = ["dev"] }] } }
        sidecars   = [{ name = "workspace-admission", env = [{ name = "TOKEN", valueFrom = { secretKeyRef = { name = "token", key = "key" } } }] }]
      }
    })]
    workspace_jobs = {
      preview_origin = "https://views.example.test"
      storage_secret = "artifacts"
      principal      = "gateway"
      projects = [{
        image               = "registry.invalid/tools@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        reservation_cents   = 25
        reservation_minutes = 145
        profile = jsonencode({
          tests   = { name = "docs-check", command = "make test", cpu = "1", memory = "1Gi", diskGiB = 2 }
          preview = { name = "docs-site", command = "make serve", port = 4123, cpu = "1", memory = "1Gi", diskGiB = 2 }
        })
      }]
    }
  }
}
run "publish_both_workspaces" {
  command = plan
  assert {
    condition = (
      yamldecode(helm_release.cloud.values[1]).pocketcoder.templates.files["docs-site.json"].spec.previews.web.port == 4123 &&
      length(yamldecode(helm_release.cloud.values[1]).pocketcoder.templates.files["docs-check.json"].spec.previews) == 0 &&
      length(yamldecode(helm_release.cloud.values[1]).pocketcoder.principals.config.principals[0].templates) == 3 &&
      length(yamldecode(helm_release.cloud.values[1]).pocketcoder.principals.config.principals[1].templates) == 1 &&
      length(yamldecode(helm_release.cloud.values[1]).workspaces.jobs.templates) == 2 &&
      yamldecode(helm_release.cloud.values[1]).pocketcoder.sidecars[0].image == yamldecode(var.release.values[0]).workspaces.image &&
      jsondecode(yamldecode(helm_release.cloud.values[1]).pocketcoder.sidecars[0].env[1].value)["docs-check"].cents == 25
    )
    error_message = "A project must register both templates with the same controller, gateway and admission policy."
  }
}
run "reject_incomplete_live_release" {
  command = plan
  variables {
    release = { name = "cloud", namespace = "team", chart = "fixture", values = [jsonencode({ workspaces = { allowLaunch = true } })] }
  }
  expect_failures = [helm_release.cloud]
}
run "reject_external_templates" {
  command = plan
  variables {
    release = merge(var.release, {
      values = concat(var.release.values, [jsonencode({ pocketcoder = { templates = { configMap = "external" } } })])
    })
  }
  expect_failures = [helm_release.cloud]
}
run "reject_bad_manifest" {
  command = plan
  variables {
    release = merge(var.release, {
      workspace_jobs = merge(var.release.workspace_jobs, {
        projects = [merge(var.release.workspace_jobs.projects[0], {
          profile = replace(var.release.workspace_jobs.projects[0].profile, "docs-site", "docs-")
        })]
      })
    })
  }
  expect_failures = [helm_release.cloud]
}
run "reject_too_many_grants" {
  command = plan
  variables {
    release = merge(var.release, {
      values = concat(var.release.values, [jsonencode({
        pocketcoder = { principals = { config = { principals = [{ name = "gateway", templates = [for i in range(99) : "existing-${i}"] }] } } }
      })])
    })
  }
  expect_failures = [helm_release.cloud]
}
