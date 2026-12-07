import { ChevronRight } from "lucide-react";
import { type ComponentPropsWithRef, type ComponentType, type CSSProperties, Fragment, type ReactNode } from "react";
import { type ResourceContextAction, ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import "./breadcrumb.css";

export interface BreadcrumbItem {
  title: ReactNode;
  url?: string;
  onClick?: () => void;
  contextMenuActions?: ResourceContextAction[];
}

export interface BreadcrumbLinkProps {
  to: string;
  children: ReactNode;
}

export interface BreadcrumbProps extends ComponentPropsWithRef<"nav"> {
  separator?: ReactNode;
  separatorGap?: CSSProperties["gap"];
  items: BreadcrumbItem[];
  linkComponent?: ComponentType<BreadcrumbLinkProps>;
}

interface BreadcrumbItemContentProps {
  item: BreadcrumbItem;
  isCurrent: boolean;
  linkComponent?: ComponentType<BreadcrumbLinkProps>;
}

const BreadcrumbItemLink = (props: BreadcrumbItemContentProps) => {
  const { item, isCurrent, linkComponent: LinkComponent } = props;
  const current = isCurrent ? "page" : undefined;
  if (item.url && LinkComponent) {
    return (
      <span className="pstdio-breadcrumb-custom">
        <LinkComponent to={item.url}>{item.title}</LinkComponent>
      </span>
    );
  }
  if (item.url) {
    return (
      <a href={item.url} aria-current={current} className="pstdio-breadcrumb-label">
        {item.title}
      </a>
    );
  }
  if (item.onClick) {
    return (
      <button type="button" onClick={item.onClick} aria-current={current} className="pstdio-breadcrumb-label">
        {item.title}
      </button>
    );
  }
  return (
    <span
      aria-current={current}
      className="pstdio-breadcrumb-label"
      tabIndex={item.contextMenuActions?.length ? 0 : undefined}
    >
      {item.title}
    </span>
  );
};

const BreadcrumbItemContent = (props: BreadcrumbItemContentProps) => {
  const { item } = props;
  const content = <BreadcrumbItemLink {...props} />;
  if (!item.contextMenuActions?.length) return content;
  return (
    <ResourceContextMenu actions={item.contextMenuActions} positioning={{ placement: "bottom-start" }}>
      <span className="pstdio-breadcrumb-trigger" tabIndex={-1}>
        {content}
      </span>
    </ResourceContextMenu>
  );
};

export const Breadcrumb = (props: BreadcrumbProps) => {
  const { separator = <ChevronRight size={14} />, separatorGap, items, linkComponent, className, ...rest } = props;
  return (
    <nav
      aria-label="breadcrumb"
      {...rest}
      className={className ? `pstdio-breadcrumb ${className}` : "pstdio-breadcrumb"}
    >
      <ol className="pstdio-breadcrumb-list" style={{ gap: separatorGap }}>
        {items.map((item, index) => {
          const isCurrent = index === items.length - 1;
          return (
            <Fragment key={index}>
              <li className="pstdio-breadcrumb-item" data-current={isCurrent || undefined}>
                <BreadcrumbItemContent item={item} isCurrent={isCurrent} linkComponent={linkComponent} />
              </li>
              {isCurrent ? null : (
                <li className="pstdio-breadcrumb-separator" aria-hidden>
                  {separator}
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
};
