resource "google_compute_global_address" "sql" {
  name          = var.resource_names.sql_range
  address_type  = "INTERNAL"
  purpose       = "VPC_PEERING"
  network       = local.network_id
  address       = var.sql_address
  prefix_length = 24

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_service_networking_connection" "sql" {
  network                 = local.network_id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.sql.name]

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_sql_database_instance" "cloud" {
  name                = var.name
  database_version    = "POSTGRES_16"
  deletion_protection = true

  settings {
    tier                        = "db-custom-1-3840"
    edition                     = "ENTERPRISE"
    availability_type           = "ZONAL"
    disk_type                   = "PD_SSD"
    disk_size                   = 20
    disk_autoresize             = true
    disk_autoresize_limit       = 100
    deletion_protection_enabled = true
    enable_dataplex_integration = true

    location_preference {
      zone = var.sql_zone
    }

    ip_configuration {
      ipv4_enabled    = false
      private_network = local.network_id
      ssl_mode        = "ENCRYPTED_ONLY"
    }

    backup_configuration {
      enabled                        = true
      start_time                     = "03:00"
      point_in_time_recovery_enabled = true
      transaction_log_retention_days = 7

      backup_retention_settings {
        retained_backups = 7
        retention_unit   = "COUNT"
      }
    }
  }

  depends_on = [google_service_networking_connection.sql]

  lifecycle {
    prevent_destroy = true
    # Cloud SQL owns disk growth once autosizing is enabled.
    ignore_changes = [settings[0].disk_size]
  }
}

resource "google_sql_database" "service" {
  for_each = toset(["manager", "relay", "psx", "pocketcoder", "workspace_budget"])

  name      = each.key
  instance  = google_sql_database_instance.cloud.name
  charset   = "UTF8"
  collation = "en_US.UTF8"

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_service_account" "sql_proxy" {
  account_id   = var.resource_names.sql_proxy_account
  display_name = "Prompt Studio Cloud SQL proxy"
}

resource "google_project_iam_member" "sql_proxy" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = google_service_account.sql_proxy.member

  condition {
    title      = var.name
    expression = "resource.name == 'projects/${var.project_id}/instances/${google_sql_database_instance.cloud.name}'"
  }
}

resource "google_project_iam_member" "sql_restore" {
  count   = var.sql_restore == null ? 0 : 1
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = google_service_account.sql_proxy.member

  condition {
    title      = "${var.name}-restore"
    expression = "resource.name == 'projects/${var.project_id}/instances/${split(":", var.sql_restore.connection_name)[2]}'"
  }

  lifecycle {
    precondition {
      condition     = split(":", var.sql_restore.connection_name)[0] == var.project_id
      error_message = "The restore instance must belong to this Google Cloud project."
    }
  }
}

resource "google_service_account_iam_member" "sql_workload" {
  service_account_id = google_service_account.sql_proxy.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "serviceAccount:${var.project_id}.svc.id.goog[${var.name}/pstdio-cloud-sql]"
}

resource "google_storage_bucket" "psx" {
  name                        = "${var.name}-psx-${data.google_project.current.number}"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_service_account" "psx" {
  account_id   = var.resource_names.psx_account
  display_name = "Prompt Studio Cloud psx object storage"
}

resource "google_storage_bucket_iam_member" "psx" {
  bucket = google_storage_bucket.psx.name
  role   = "roles/storage.objectAdmin"
  member = google_service_account.psx.member
}
