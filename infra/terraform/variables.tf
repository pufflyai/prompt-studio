# Names the cluster and defaults the app name, for example "pstdio-production".
variable "name" {
  type = string
}

variable "app_name" {
  description = "The App Platform name when it differs from the database cluster name."
  type        = string
  default     = null
}

variable "app_region" {
  type = string
}

variable "database_region" {
  type = string
}

variable "database_size" {
  type    = string
  default = "db-s-1vcpu-1gb"
}

variable "spaces_region" {
  type = string
}

variable "bucket_name" {
  type = string
}

# Both services share this host: https://<host><relay_path> and https://<host><manager_path>.
variable "host" {
  type = string
}

variable "relay_path" {
  type    = string
  default = "/relay"
}

variable "manager_path" {
  type    = string
  default = "/accounts"
}

variable "psx_path" {
  type    = string
  default = "/psx"
}

# A DigitalOcean DNS zone that contains the host. App Platform then creates its record. Leave
# it null to manage DNS elsewhere.
variable "dns_zone" {
  type    = string
  default = null
}

variable "image_registry" {
  type = object({ type = string, name = string })
  default = {
    type = "GHCR"
    name = "pufflyai"
  }
}

variable "image_repositories" {
  type = object({ relay = string, manager = string, psx = optional(string, "prompt-studio/psx") })
  default = {
    relay   = "prompt-studio/relay"
    manager = "prompt-studio/account-manager"
    psx     = "prompt-studio/psx"
  }
}

# Released digests. App Platform never builds source or updates an image on its own.
variable "image_digests" {
  type = object({ relay = string, manager = string, psx = optional(string) })
  validation {
    condition = alltrue([
      for service in var.services : can(regex("^sha256:[0-9a-f]{64}$", var.image_digests[service]))
    ])
    error_message = "Pin every selected service image to a released SHA-256 digest."
  }
}

# "username:token" for a private registry. Public images need none.
variable "registry_credentials" {
  type      = string
  sensitive = true
  default   = null
}

variable "relay_secrets" {
  type = object({
    S3_ACCESS_KEY_ID             = string
    S3_SECRET_ACCESS_KEY         = string
    RELAY_ACCESS_TRUST           = string
    PROJECT_DELETION_RELAY_TOKEN = optional(string)
  })
  sensitive = true
}

variable "manager_secrets" {
  type = object({
    BETTER_AUTH_SECRET           = string
    GOOGLE_CLIENT_ID             = optional(string)
    GOOGLE_CLIENT_SECRET         = optional(string)
    MICROSOFT_CLIENT_ID          = optional(string)
    MICROSOFT_CLIENT_SECRET      = optional(string)
    GITHUB_CLIENT_ID             = optional(string)
    GITHUB_CLIENT_SECRET         = optional(string)
    GITHUB_USER_IDS              = optional(string)
    GITHUB_ORGANIZATION          = optional(string)
    GITHUB_ORGANIZATION_ID       = optional(string)
    SIGN_IN_ALLOWLIST            = optional(string)
    PROJECT_DELETION_RELAY_TOKEN = optional(string)
    BILLING_PROVIDER             = optional(string)
    BILLING_SECRET               = optional(string)
    BILLING_EVENT_SECRET         = optional(string)
    BILLING_SEAT_PRICE_ID        = optional(string)
  })
  sensitive = true
  validation {
    condition = alltrue([
      for provider in ["GOOGLE", "MICROSOFT", "GITHUB"] :
      (var.manager_secrets["${provider}_CLIENT_ID"] != null) == (var.manager_secrets["${provider}_CLIENT_SECRET"] != null)
      ]) && anytrue([
      for provider in ["GOOGLE", "MICROSOFT", "GITHUB"] : var.manager_secrets["${provider}_CLIENT_ID"] != null
      ]) && alltrue([
      for key, value in var.manager_secrets : trimspace(value) != "" if value != null && key != "PROJECT_DELETION_RELAY_TOKEN"
    ])
    error_message = "Configure at least one complete provider pair and omit unused sign-in settings."
  }
  validation {
    condition = (
      (var.manager_secrets.GITHUB_ORGANIZATION == null) == (var.manager_secrets.GITHUB_ORGANIZATION_ID == null) &&
      (var.manager_secrets.GITHUB_ORGANIZATION_ID == null || can(regex("^[1-9][0-9]*$", var.manager_secrets.GITHUB_ORGANIZATION_ID))) &&
      (var.manager_secrets.GITHUB_USER_IDS == null || can(regex("^ *[1-9][0-9]*( *, *[1-9][0-9]*)* *$", var.manager_secrets.GITHUB_USER_IDS))) &&
      (var.manager_secrets.GITHUB_CLIENT_ID == null ?
        var.manager_secrets.GITHUB_ORGANIZATION == null && var.manager_secrets.GITHUB_USER_IDS == null :
      var.manager_secrets.SIGN_IN_ALLOWLIST == null || var.manager_secrets.GITHUB_USER_IDS != null)
    )
    error_message = "GitHub restrictions require credentials, paired organization name and numeric ID, and numeric user IDs when a sign-in list is configured."
  }
}

variable "cloud_access" {
  description = "Who gets Cloud. \"everyone\" covers every account and team that can sign in. \"granted\" waits for an operator."
  type        = string
  default     = "granted"
  nullable    = false
  validation {
    condition     = contains(["granted", "everyone"], var.cloud_access)
    error_message = "cloud_access must be granted or everyone."
  }
}

variable "manager_managed_packages_enabled" {
  description = "Configure managed-package storage on the account manager. Disable when rolling out another service while retaining an older manager image."
  type        = bool
  default     = true
  nullable    = false
}


# Required only when services includes psx.
variable "psx_secrets" {
  type = object({
    S3_ACCESS_KEY_ID        = string
    S3_SECRET_ACCESS_KEY    = string
    PSX_PUBLISH_TOKEN       = optional(string)
    PSX_PUBLISHER_BOOTSTRAP = optional(string)
  })
  sensitive = true
  default   = null
  validation {
    condition     = !contains(var.services, "psx") || var.psx_secrets != null
    error_message = "Set psx_secrets to run psx."
  }
}

# The first deployment runs only the manager: the relay must trust the manager's signing
# keys, which exist only once the manager runs. Every later deployment runs both. Add psx
# to run the extension registry in the same app.
variable "services" {
  type    = set(string)
  default = ["relay", "manager"]
  validation {
    condition     = contains(var.services, "manager") && length(setsubtract(var.services, ["relay", "manager", "psx"])) == 0
    error_message = "Run the manager, alone or with the relay and psx."
  }
}
