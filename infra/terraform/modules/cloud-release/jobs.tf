# Helm replaces lists as a whole. Modify only the selected principal and admission
# sidecar in the last document defining each list, preserving other entries.
locals {
  values        = [for document in var.release.values : yamldecode(document)]
  launch        = try(reverse([for v in local.values : v.workspaces.allowLaunch if can(v.workspaces.allowLaunch)])[0], false)
  extra_env     = try(reverse([for v in local.values : v.pocketcoder.extraEnv if can(v.pocketcoder.extraEnv)])[0], [])
  views         = [for e in local.extra_env : try(jsondecode(e.value).origin, "") if e.name == "POCKETCODER_PUBLIC_VIEWS"]
  gateway_image = try(reverse([for v in local.values : v.workspaces.image if can(v.workspaces.image)])[0], "")
  settings      = var.release.workspace_jobs
  projects      = [for p in try(local.settings.projects, []) : merge(p, { profile = jsondecode(p.profile) })]
  jobs = { for job in flatten([for p in local.projects : [for kind in ["tests", "preview"] : {
    name    = p.profile[kind].name
    kind    = kind
    image   = p.image
    cpu     = tostring(p.profile[kind].cpu)
    memory  = p.profile[kind].memory
    disk    = p.profile[kind].diskGiB
    port    = kind == "preview" ? tonumber(p.profile.preview.port) : 1
    command = p.profile[kind].command
    cents   = p.reservation_cents
    minutes = p.reservation_minutes
  }]]) : job.name => job }
  external_templates = try(reverse([for v in local.values : v.pocketcoder.templates.configMap if can(v.pocketcoder.templates.configMap)])[0], "")
  base_templates     = merge({}, [for v in local.values : v.pocketcoder.templates.files if can(v.pocketcoder.templates.files)]...)
  principals         = try(reverse([for v in local.values : v.pocketcoder.principals.config.principals if can(v.pocketcoder.principals.config.principals)])[0], [])
  sidecars           = try(reverse([for v in local.values : v.pocketcoder.sidecars if can(v.pocketcoder.sidecars)])[0], [])
  gateway            = [for p in local.principals : p if p.name == try(local.settings.principal, "")]
  admission          = [for s in local.sidecars : s if s.name == "workspace-admission"]
  reservations       = { for name, j in local.jobs : name => { minutes = j.minutes, cents = j.cents } }
  specs = { for name, j in local.jobs : name => {
    image       = j.image
    harness     = { command = ["bun", "/opt/pstdio/job.ts"], env = merge({ HOME = "/workspace" }, j.kind == "preview" ? { PORT = tostring(j.port), WORKSPACE_PREVIEW_ORIGIN = local.settings.preview_origin } : {}) }
    resources   = { cpu = j.cpu, memory = j.memory, ephemeralStorage = "${j.disk + 1}Gi" }
    persistence = { mounts = [{ name = "checkout", target = "/workspace", maxBytes = j.disk * 1024 * 1024 * 1024, maxFiles = 2000000 }] }
    timeouts    = { start = "7m", maxAge = "2h", idle = "2h", disconnectGrace = "30s", terminateGrace = "10s" }
    previews    = j.kind == "preview" ? { web = { port = j.port } } : {}
  } }
  templates = { for name, s in local.specs : name => {
    apiVersion = "pocketcoder.dev/v1alpha1"
    kind       = "Template"
    metadata   = { name = name }
    spec       = merge(s, { version = "1.0.0-${substr(sha256(jsonencode(s)), 0, 16)}" })
  } }
  job_values = local.settings == null ? [] : [yamlencode({
    workspaces = {
      jobs = {
        storageSecret = local.settings.storage_secret
        previewOrigin = local.settings.preview_origin
        templates     = [for name, t in local.templates : { kind = local.jobs[name].kind, name = name, version = t.spec.version }]
      }
    }
    pocketcoder = {
      templates = { files = { for name, t in local.templates : "${name}.json" => t } }
      principals = { config = { principals = [for p in local.principals : merge(p, {
        templates = p.name == local.settings.principal ? distinct(concat(p.templates, keys(local.jobs))) : p.templates
      })] } }
      sidecars = [for s in local.sidecars : merge(s, jsondecode(s.name == "workspace-admission" ? jsonencode({
        image = local.gateway_image
        env   = concat([for entry in try(s.env, []) : entry if entry.name != "WORKSPACE_JOB_RESERVATIONS"], [{ name = "WORKSPACE_JOB_RESERVATIONS", value = jsonencode(local.reservations) }])
      }) : "{}"))]
    }
  })]
}
