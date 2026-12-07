import { Button, ButtonGroup, Icon, IconButton, Kbd } from "@chakra-ui/react";
import { ChevronDown, Download, Plus, Settings, Trash2 } from "lucide-react";
import { HorizontalMenuStack } from "@/components/layout/horizontal-menu-stack";
import { GalleryCard, GallerySection } from "../gallery-frame";

export const ButtonsSection = () => {
  return (
    <GallerySection title="Buttons & actions" description="Action variants, sizes, states, and groupings.">
      <GalleryCard title="Variants" names={["Button"]}>
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
          <Button variant="primary">Primary</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="subtle">Subtle</Button>
        </div>
      </GalleryCard>

      <GalleryCard title="Sizes" names={["Button"]}>
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap", alignItems: "center" }}>
          <Button size="2xs" variant="primary">
            2xs
          </Button>
          <Button size="xs" variant="primary">
            Xs
            <Kbd as="span" size="sm">
              Ctrl K
            </Kbd>
          </Button>
          <Button size="sm" variant="primary">
            Sm
          </Button>
          <Button size="md" variant="primary">
            Md
          </Button>
          <Button size="lg" variant="primary">
            Lg
          </Button>
        </div>
      </GalleryCard>

      <GalleryCard title="States" names={["Button"]}>
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
          <Button variant="primary" loading>
            Loading
          </Button>
          <Button variant="primary" disabled>
            <Icon as={Settings} />
            Disabled
          </Button>
          <Button variant="ghost" gap="xs">
            <Icon as={Download} />
            With icon
          </Button>
          <Button variant="destructive">
            <Icon as={Trash2} />
            Destructive
          </Button>
        </div>
      </GalleryCard>

      <GalleryCard title="Icon buttons" names={["IconButton"]}>
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)" }}>
          <IconButton variant="primary" aria-label="Add item">
            <Icon as={Plus} />
          </IconButton>
          <IconButton variant="outline" aria-label="Settings">
            <Icon as={Settings} />
          </IconButton>
          <IconButton variant="destructive-ghost" aria-label="Delete">
            <Icon as={Trash2} />
          </IconButton>
          <IconButton variant="destructive-ghost" aria-label="Delete permanently">
            <Icon as={Trash2} />
          </IconButton>
        </div>
      </GalleryCard>

      <GalleryCard title="Groups" names={["HStack", "HorizontalMenuStack", "ButtonGroup"]}>
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)" }}>
          <Button variant="primary">Save</Button>
          <Button variant="outline">Cancel</Button>
        </div>
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
          <ButtonGroup size="sm" variant="outline" attached>
            <Button variant="outline">Button</Button>
            <IconButton variant="outline" aria-label="More actions">
              <Icon as={ChevronDown} />
            </IconButton>
          </ButtonGroup>
          <ButtonGroup size="xs" variant="subtle" attached>
            <Button variant="subtle">Filter</Button>
            <IconButton variant="subtle" aria-label="Filter options">
              <Icon as={ChevronDown} />
            </IconButton>
          </ButtonGroup>
        </div>
        <HorizontalMenuStack>
          <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)" }}>
            <Button variant="ghost">Home</Button>
            <Button variant="ghost">About</Button>
          </div>
          <Button variant="outline">Settings</Button>
        </HorizontalMenuStack>
      </GalleryCard>
    </GallerySection>
  );
};
