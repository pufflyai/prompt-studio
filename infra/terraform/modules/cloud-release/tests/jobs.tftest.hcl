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
        principals = { config = { principals = [{ name = "gateway", templates = ["dev"], scopes = ["templates:read"] }, { name = "other", templates = ["dev"], scopes = ["templates:read"] }] } }
        sidecars   = [{ name = "workspace-admission", env = [{ name = "TOKEN", valueFrom = { secretKeyRef = { name = "token", key = "key" } } }] }]
      }
    })]
    workspace_jobs = {
      preview_origin      = "https://views.example.test"
      storage_secret      = "artifacts"
      principal           = "gateway"
      image               = "registry.invalid/tools@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      max_cpu             = 4
      max_memory_gib      = 8
      max_disk_gib        = 32
      reservation_minutes = 145
      reservation_cents   = 25
    }
  }
}

run "infrastructure_without_project_templates" {
  command = plan
  assert {
    condition = (
      !can(yamldecode(helm_release.cloud.values[1]).pocketcoder.templates) &&
      !can(yamldecode(helm_release.cloud.values[1]).workspaces.jobs.templates) &&
      yamldecode(helm_release.cloud.values[1]).workspaces.jobs.policy.maxCpu == 4 &&
      contains(yamldecode(helm_release.cloud.values[1]).pocketcoder.principals.config.principals[0].scopes, "templates:write") &&
      !contains(yamldecode(helm_release.cloud.values[1]).pocketcoder.principals.config.principals[1].scopes, "templates:write") &&
      length(yamldecode(helm_release.cloud.values[1]).pocketcoder.principals.config.principals[1].templates) == 1 &&
      yamldecode(helm_release.cloud.values[1]).pocketcoder.sidecars[0].image == yamldecode(var.release.values[0]).workspaces.image &&
      jsondecode(yamldecode(helm_release.cloud.values[1]).pocketcoder.sidecars[0].env[1].value)["workspace-job"].cents == 25
    )
    error_message = "Only infrastructure limits and gateway permissions belong in the release."
  }
}
run "reject_incomplete_live_release" {
  command = plan
  variables {
    release = { name = "cloud", namespace = "team", chart = "fixture", values = [jsonencode({ workspaces = { allowLaunch = true } })] }
  }
  expect_failures = [helm_release.cloud]
}
run "existing_external_templates_are_untouched" {
  command = plan
  variables {
    release = merge(var.release, { values = concat(var.release.values, [jsonencode({ pocketcoder = { templates = { configMap = "external" } } })]) })
  }
}
run "reject_unpinned_job_image" {
  command = plan
  variables {
    release = merge(var.release, { workspace_jobs = merge(var.release.workspace_jobs, { image = "tools:latest" }) })
  }
  expect_failures = [helm_release.cloud]
}
run "reject_too_many_grants" {
  command = plan
  variables {
    release = merge(var.release, {
      values = concat(var.release.values, [jsonencode({
        pocketcoder = { principals = { config = { principals = [{ name = "gateway", scopes = ["templates:read"], templates = [for i in range(100) : "existing-${i}"] }] } } }
      })])
    })
  }
  expect_failures = [helm_release.cloud]
}
