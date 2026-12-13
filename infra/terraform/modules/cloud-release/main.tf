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
  })
  description = "Pinned chart archive and the ordered, non-secret Helm values document contents."
}

resource "helm_release" "cloud" {
  name      = var.release.name
  namespace = var.release.namespace
  chart     = var.release.chart
  values = concat(
    var.release.values,
    var.release.source_revision == null ? [] : [yamlencode({
      sourceRevision = var.release.source_revision
    })],
  )

  create_namespace = true
  atomic           = true
  cleanup_on_fail  = true
  timeout          = 900
}
