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
      google_container_node_pool.cloud["pstdio-cloud-system"].initial_node_count == 1 &&
      google_container_node_pool.cloud["pstdio-cloud-system"].autoscaling[0].total_min_node_count == 1 &&
      length(google_container_node_pool.cloud["pstdio-cloud-system"].node_config[0].taint) == 0
    )
    error_message = "A fresh cluster needs one untainted node for cluster services."
  }

  assert {
    condition = (
      google_container_node_pool.cloud["pstdio-cloud-sandbox"].autoscaling[0].total_min_node_count == 0 &&
      google_container_node_pool.cloud["pstdio-cloud-sandbox"].autoscaling[0].total_max_node_count == 12 &&
      google_container_node_pool.cloud["pstdio-cloud-sandbox"].node_config[0].sandbox_config[0].type == "GVISOR"
    )
    error_message = "The gVisor workspace pool must scale between zero and twelve nodes."
  }
}
