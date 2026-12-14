terraform {
  required_providers {
    helm = {
      source  = "hashicorp/helm"
      version = ">= 3.1, < 4.0"
    }
  }
}

variable "release" {
  type = object({
    name            = string
    namespace       = string
    chart           = string
    values          = list(string)
    source_revision = optional(string)
    workspace_jobs = optional(object({
      principal           = string
      storage_secret      = string
      preview_origin      = string
      image               = string
      max_cpu             = number
      max_memory_gib      = number
      max_disk_gib        = number
      reservation_minutes = number
      reservation_cents   = number
    }))
  })
  description = "Pinned chart archive and the ordered, non-secret Helm values document contents."
}

resource "helm_release" "cloud" {
  name      = var.release.name
  namespace = var.release.namespace
  chart     = var.release.chart
  values = concat(
    var.release.values,
    local.job_values,
    var.release.source_revision == null ? [] : [yamlencode({
      sourceRevision = var.release.source_revision
    })],
  )

  create_namespace = true
  atomic           = true
  lifecycle {
    precondition {
      condition = (!local.launch && local.settings == null) || (
        length(local.gateway) == 1 && length(local.admission) == 1 &&
        can(regex("^[^ @]+@sha256:[0-9a-f]{64}$", local.gateway_image)) &&
        length(local.views) == 1 && try(local.views[0] == local.settings.preview_origin && trimspace(local.settings.storage_secret) != "", false)
      )
      error_message = "Workspace launches need workspace_jobs with a matching gateway principal, admission sidecar, pinned workspaces image, transfer storage and matching POCKETCODER_PUBLIC_VIEWS."
    }
    precondition {
      condition     = alltrue([for p in local.gateway : length(distinct(concat(p.templates, [local.job_family]))) <= 100])
      error_message = "Reserve one of the gateway's 100 grants for workspace jobs."
    }
    precondition {
      condition = local.settings == null ? true : (
        can(regex("^[^ @]+@sha256:[0-9a-f]{64}$", local.settings.image)) &&
        alltrue([for n in [local.settings.max_cpu, local.settings.max_memory_gib, local.settings.max_disk_gib, local.settings.reservation_minutes, local.settings.reservation_cents] : n >= 1 && n == floor(n)]) &&
        local.settings.reservation_minutes >= 130 && local.settings.reservation_minutes <= 1440 && local.settings.reservation_cents <= 20000
      )
      error_message = "Provide a pinned workspace job image, positive resource ceilings and a reservation covering startup, two hours and cleanup."
    }
  }
  cleanup_on_fail = true
  timeout         = 900
}
