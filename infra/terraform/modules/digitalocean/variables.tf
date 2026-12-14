variable "name" {
  type        = string
  description = "DOKS deployment name."
}

variable "region" {
  type        = string
  description = "DigitalOcean region shared by the cluster and its VPC."
  default     = "ams3"
}

variable "kubernetes_version" {
  type        = string
  description = "Supported DOKS version slug."
}

variable "vpc_id" {
  type        = string
  description = "ID of the existing deployment VPC."
}

variable "operator_cidrs" {
  type        = set(string)
  description = "Addresses allowed to access the Kubernetes control plane."

  validation {
    condition = length(var.operator_cidrs) > 0 && alltrue([
      for cidr in var.operator_cidrs : can(cidrhost(cidr, 0)) && !endswith(cidr, "/0")
    ])
    error_message = "Provide at least one valid operator CIDR with a nonzero prefix."
  }
}

variable "workspace_min_nodes" {
  type        = number
  description = "Use zero when the DigitalOcean team has scale-to-zero enabled."
  default     = 1

  validation {
    condition     = contains([0, 1], var.workspace_min_nodes)
    error_message = "The workspace pool minimum must be zero or one."
  }
}

variable "workspace_node_size" {
  type        = string
  description = "DOKS worker size slug. Allow for the largest project job plus system overhead."
  default     = "s-2vcpu-4gb"
}
