variable "project_id" {
  type        = string
  description = "Google Cloud project hosting Prompt Studio Cloud."
}

variable "region" {
  type        = string
  description = "Region of the cluster, database, image registry and edge."
}

variable "cluster_location" {
  type        = string
  description = "Zone or region of the existing GKE Standard cluster."
}

variable "cluster_name" {
  type        = string
  description = "Name of the existing GKE Standard cluster with Workload Identity and private nodes."
}

variable "node_zone" {
  type        = string
  description = "Single zone for the dedicated node pools."
}

variable "network_name" {
  type        = string
  description = "Existing cluster VPC in the same project."
}

variable "node_service_account" {
  type        = string
  description = "Existing GKE node service account email."
}

variable "name" {
  type        = string
  description = "Deployment name used for the namespaces and regional resources."
  default     = "pstdio-cloud"
}

variable "sql_address" {
  type        = string
  description = "Unused RFC 1918 network address for the Cloud SQL private service /24."
}

variable "sql_zone" {
  type        = string
  description = "Cloud SQL primary zone."
}

variable "resource_names" {
  type = object({
    sql_range         = optional(string, "pstdio-cloud-sql-private")
    sql_proxy_account = optional(string, "pstdio-cloud-sql-proxy")
    psx_account       = optional(string, "pstdio-cloud-psx-storage")
  })
  description = "Project-wide resource names. Provide distinct names for additional deployments in the same project."
  default     = {}
}

variable "system_pool" {
  type = object({
    name         = optional(string, "pstdio-cloud-system")
    label        = optional(string, "system")
    machine_type = optional(string, "e2-standard-2")
    disk_size_gb = optional(number, 40)
  })
  description = "Dedicated pool for Cloud services."
  default     = {}
}

variable "workspace_pool" {
  type = object({
    name         = optional(string, "pstdio-cloud-sandbox")
    label        = optional(string, "workspace")
    machine_type = optional(string, "e2-custom-6-12288")
    disk_size_gb = optional(number, 96)
    max_nodes    = optional(number, 12)
  })
  description = "Dedicated gVisor pool for Cloud Workspaces."
  default     = {}

  validation {
    condition     = var.workspace_pool.max_nodes >= 1 && var.workspace_pool.max_nodes <= 12 && floor(var.workspace_pool.max_nodes) == var.workspace_pool.max_nodes
    error_message = "The workspace pool maximum must be a whole number between 1 and 12."
  }
}

variable "sql_restore" {
  type = object({
    connection_name = string
    switch_proxy    = optional(bool, false)
  })
  description = "Temporarily authorize a restored Cloud SQL instance in this project. Switch the SQL proxy after the restored instance has been verified."
  default     = null

  validation {
    condition     = var.sql_restore == null ? true : can(regex("^[a-z][a-z0-9-]+:[a-z0-9-]+:[a-z][a-z0-9-]+$", var.sql_restore.connection_name))
    error_message = "Use a Cloud SQL connection name in project:region:instance form."
  }
}
