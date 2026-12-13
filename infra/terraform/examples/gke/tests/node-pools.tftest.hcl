mock_provider "google" {
  mock_data "google_project" {
    defaults = { number = "123456789012" }
  }
}

mock_provider "helm" {}

variables {
  project_id           = "example-test-project"
  region               = "us-central1"
  cluster_location     = "us-central1-a"
  cluster_name         = "example"
  node_zone            = "us-central1-a"
  network_name         = "example"
  node_service_account = "example@example-test-project.iam.gserviceaccount.com"
  sql_address          = "10.80.0.0"
  sql_zone             = "us-central1-a"
}

run "new_cluster_has_system_capacity" {
  command = plan

  module {
    source = "../../modules/gke"
  }

  variables {
    new_cluster = {
      subnetwork         = "projects/example-test-project/regions/us-central1/subnetworks/example"
      service_range_name = "services"
    }
  }

  assert {
    condition = (
      module.system_pool.scheduling.initial_size == 1 &&
      module.system_pool.scheduling.autoscaling.total_min_node_count == 1 &&
      length(module.system_pool.scheduling.taints) == 0
    )
    error_message = "A fresh cluster needs one untainted node for cluster services."
  }

  assert {
    condition = (
      module.workspace_pool.scheduling.autoscaling.total_min_node_count == 0 &&
      module.workspace_pool.scheduling.autoscaling.total_max_node_count == 12 &&
      module.workspace_pool.scheduling.sandbox[0].type == "GVISOR"
    )
    error_message = "The gVisor workspace pool must scale between zero and twelve nodes."
  }
}
