-- Apply once to a dedicated PostgreSQL database shared by the DOKS deployments.
CREATE SCHEMA pstdio_workspace_budget;

CREATE TABLE pstdio_workspace_budget.months (
  month date PRIMARY KEY CHECK (extract(day FROM month) = 1),
  fixed_cents integer NOT NULL CHECK (fixed_cents BETWEEN 0 AND 20000)
);

CREATE TABLE pstdio_workspace_budget.reservations (
  deployment text NOT NULL,
  workspace_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  template_name text NOT NULL,
  reserved_until timestamp with time zone NOT NULL,
  released_at timestamp with time zone,
  PRIMARY KEY (deployment, workspace_id)
);
CREATE INDEX workspace_budget_pending ON pstdio_workspace_budget.reservations (deployment, reserved_until)
  WHERE released_at IS NULL;

CREATE TABLE pstdio_workspace_budget.charges (
  deployment text NOT NULL,
  workspace_id uuid NOT NULL,
  month date NOT NULL REFERENCES pstdio_workspace_budget.months,
  cents integer NOT NULL CHECK (cents BETWEEN 1 AND 20000),
  PRIMARY KEY (deployment, workspace_id, month),
  FOREIGN KEY (deployment, workspace_id) REFERENCES pstdio_workspace_budget.reservations
);
CREATE INDEX workspace_budget_charge_month ON pstdio_workspace_budget.charges (month);
