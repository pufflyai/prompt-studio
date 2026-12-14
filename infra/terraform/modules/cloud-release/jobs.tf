# Helm replaces lists as a whole. Modify only the selected principal and admission
# sidecar in the last document defining each list, preserving other entries.
locals {
  values        = [for document in var.release.values : yamldecode(document)]
  launch        = try(reverse([for v in local.values : v.workspaces.allowLaunch if can(v.workspaces.allowLaunch)])[0], false)
  extra_env     = try(reverse([for v in local.values : v.pocketcoder.extraEnv if can(v.pocketcoder.extraEnv)])[0], [])
  views         = [for e in local.extra_env : try(jsondecode(e.value).origin, "") if e.name == "POCKETCODER_PUBLIC_VIEWS"]
  gateway_image = try(reverse([for v in local.values : v.workspaces.image if can(v.workspaces.image)])[0], "")
  settings      = var.release.workspace_jobs
  principals    = try(reverse([for v in local.values : v.pocketcoder.principals.config.principals if can(v.pocketcoder.principals.config.principals)])[0], [])
  sidecars      = try(reverse([for v in local.values : v.pocketcoder.sidecars if can(v.pocketcoder.sidecars)])[0], [])
  gateway       = [for p in local.principals : p if p.name == try(local.settings.principal, "")]
  admission     = [for s in local.sidecars : s if s.name == "workspace-admission"]
  # Only the gateway can issue runtime versions for this internal permission.
  # Project templates never enter the deployment or its state.
  job_family = "workspace-job"
  job_values = local.settings == null ? [] : [yamlencode({
    workspaces = {
      jobs = {
        storageSecret = local.settings.storage_secret
        policy = {
          previewOrigin = local.settings.preview_origin
          image         = local.settings.image
          maxCpu        = local.settings.max_cpu
          maxMemoryGiB  = local.settings.max_memory_gib
          maxDiskGiB    = local.settings.max_disk_gib
        }
      }
    }
    pocketcoder = {
      principals = { config = { principals = [for p in local.principals : merge(p, {
        templates = p.name == local.settings.principal ? distinct(concat(p.templates, [local.job_family])) : p.templates
        scopes    = p.name == local.settings.principal ? distinct(concat(p.scopes, ["templates:write"])) : p.scopes
      })] } }
      sidecars = [for s in local.sidecars : merge(s, jsondecode(s.name == "workspace-admission" ? jsonencode({
        image = local.gateway_image
        env = concat([for entry in try(s.env, []) : entry if entry.name != "WORKSPACE_JOB_RESERVATIONS"], [{
          name  = "WORKSPACE_JOB_RESERVATIONS"
          value = jsonencode({ (local.job_family) = { minutes = local.settings.reservation_minutes, cents = local.settings.reservation_cents } })
        }])
      }) : "{}"))]
    }
  })]
}
