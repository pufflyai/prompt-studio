import { Box, HStack, Stack, Text } from "@chakra-ui/react";
import type { PageRef } from "@pstdio/sdk/extensions";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { createWorkbench, type WorkbenchCore, type WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { type BoomboxTrack, boomboxTracks } from "./boombox-data";
import { BoomboxNav, BoomboxRail } from "./boombox-navigation";
import { createShowcaseStore, usePageSelection, useShowcaseStore } from "./showcase-store";
import { boomboxTheme } from "./themes";

const homePage: PageRef = { extensionId: "preview.showcases", kind: "page", id: "boombox" };
const store = createShowcaseStore({ playing: true, likedIds: ["paper-moon"], queueIds: ["afterimage", "still-life"] });
const Artwork = (props: { size?: string; track: BoomboxTrack }) => (
  <Box
    flexShrink={0}
    w={props.size ?? "12"}
    aspectRatio="1"
    borderRadius="md"
    bgGradient="to-br"
    gradientFrom={`${props.track.tint}.500`}
    gradientTo="bg.panel"
    display="grid"
    placeItems="center"
  >
    <WorkbenchIcon name="AudioWaveform" color="white" size={20} />
  </Box>
);
const Playlist = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const state = useShowcaseStore(store);
  const activeId = usePageSelection(input.workbench) ?? boomboxTracks[0].id;
  const play = (track: BoomboxTrack) => {
    store.setState({ playing: true });
    input.workbench.pageLocations.updateParams({ selection: track.id });
  };
  return (
    <div
      className="dashboard-stack"
      style={{ gap: 0, height: "100%", overflow: "hidden", backgroundColor: "var(--ui-background)" }}
    >
      <HStack p={{ base: "lg", md: "xl" }} align="end" bgGradient="to-b" gradientFrom="bg.muted" gradientTo="bg">
        <Box
          boxSize={{ base: "28", md: "40" }}
          borderRadius="lg"
          bgGradient="to-br"
          gradientFrom="purple.500"
          gradientTo="orange.500"
          display="grid"
          placeItems="center"
          boxShadow="lg"
        >
          <WorkbenchIcon name="SunMedium" color="white" size={44} />
        </Box>
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
          <p className="dashboard-label-caption">PLAYLIST</p>
          <p className="dashboard-label-title" style={{ fontWeight: 600 }}>
            Lazy Sunday
          </p>
          <p style={{ color: "var(--ui-muted-foreground)" }}>Warm electronics for a slow start.</p>
          <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
            Ari Park · 5 songs · 19 min
          </p>
        </div>
      </HStack>
      <Stack flex="1" minH="0" overflowY="auto" gap="xs" px={{ base: "md", md: "xl" }} py="lg">
        <div
          className="dashboard-row dashboard-label-caption"
          style={{
            gap: "var(--ui-spacing)",
            paddingInline: "var(--pstdio-space-lg)",
            color: "var(--ui-muted-foreground)",
          }}
        >
          <p style={{ width: "calc(var(--ui-spacing) * 8)" }}>#</p>
          <p style={{ flex: "1" }}>TITLE</p>
          <Text display={{ base: "none", lg: "block" }} flex="1">
            ALBUM
          </Text>
          <WorkbenchIcon name="Clock3" />
        </div>
        {boomboxTracks.map((track) => {
          const active = activeId === track.id;
          return (
            <HStack
              key={track.id}
              p="sm"
              borderRadius="md"
              bg={active ? "bg.active" : undefined}
              _hover={{ bg: "bg.hover" }}
              cursor="pointer"
              onClick={() => play(track)}
            >
              <SdkButton
                aria-label={`Play ${track.title} by ${track.artist}`}
                data-size="xs"
                data-variant="ghost"
                onClick={(event) => {
                  event.stopPropagation();
                  play(track);
                }}
                style={{ color: active ? "var(--pstdio-fg-success)" : "var(--ui-muted-foreground)" }}
              >
                <WorkbenchIcon name={active && state.playing ? "AudioLines" : "Play"} />
              </SdkButton>
              <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", flex: "1", minWidth: 0 }}>
                <Artwork track={track} />
                <div className="dashboard-stack" style={{ gap: 0, minWidth: 0 }}>
                  <p
                    className="dashboard-text-small"
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      color: active ? "var(--pstdio-fg-success)" : "var(--ui-foreground)",
                      fontWeight: 600,
                    }}
                  >
                    {track.title}
                  </p>
                  <p
                    className="dashboard-text-caption"
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      color: "var(--ui-muted-foreground)",
                      fontWeight: 400,
                    }}
                  >
                    {track.artist}
                  </p>
                </div>
              </div>
              <Text display={{ base: "none", lg: "block" }} flex="1" color="fg.muted" textStyle="paragraph/S/regular">
                {track.album}
              </Text>
              <SdkButton
                aria-label={state.likedIds.includes(track.id) ? `Unlike ${track.title}` : `Like ${track.title}`}
                data-size="xs"
                data-variant="ghost"
                onClick={(event) => {
                  event.stopPropagation();
                  store.setState((current) => ({
                    ...current,
                    likedIds: current.likedIds.includes(track.id)
                      ? current.likedIds.filter((id) => id !== track.id)
                      : [...current.likedIds, track.id],
                  }));
                }}
              >
                <WorkbenchIcon name="Heart" color={state.likedIds.includes(track.id) ? "fg.success" : "fg.muted"} />
              </SdkButton>
              <p
                className="dashboard-text-small"
                style={{ width: "calc(var(--ui-spacing) * 10)", color: "var(--ui-muted-foreground)", fontWeight: 400 }}
              >
                {track.duration}
              </p>
            </HStack>
          );
        })}
      </Stack>
    </div>
  );
};
const SongDetails = (props: { workbench: WorkbenchCore }) => {
  const state = useShowcaseStore(store);
  const activeId = usePageSelection(props.workbench);
  const track = boomboxTracks.find((item) => item.id === activeId) ?? boomboxTracks[0];
  const queued = state.queueIds.flatMap((id) => boomboxTracks.filter((item) => item.id === id));
  return (
    <section
      aria-label="Song details"
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-2xl)", height: "100%", overflowY: "auto", padding: "var(--pstdio-space-2xl)" }}
    >
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-label-caption">NOW PLAYING</p>
        <Artwork track={track} size="min(100%, 12rem)" />
        <h2 className="dashboard-label-title" style={{ fontWeight: 600 }}>
          {track.title}
        </h2>
        <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
          {track.artist}
        </p>
        <p className="dashboard-text-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
          {track.album} · {track.duration}
        </p>
      </div>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-text-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
          Next up
        </p>
        {queued.map((track) => (
          <div key={track.id} className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
            <Artwork track={track} />
            <div className="dashboard-stack" style={{ gap: 0, flex: "1" }}>
              <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
                {track.title}
              </p>
              <p className="dashboard-text-caption" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
                {track.artist}
              </p>
            </div>
            <SdkButton
              aria-label={`Remove ${track.title} from queue`}
              data-size="xs"
              data-variant="ghost"
              onClick={() => store.setState({ queueIds: state.queueIds.filter((id) => id !== track.id) })}
            >
              <WorkbenchIcon name="X" />
            </SdkButton>
          </div>
        ))}
      </div>
    </section>
  );
};
const Player = (props: { workbench: WorkbenchCore }) => {
  const state = useShowcaseStore(store);
  const activeId = usePageSelection(props.workbench);
  const track = boomboxTracks.find((item) => item.id === activeId) ?? boomboxTracks[0];
  const skip = (step: number) => {
    const index = (boomboxTracks.indexOf(track) + step + boomboxTracks.length) % boomboxTracks.length;
    props.workbench.pageLocations.updateParams({ selection: boomboxTracks[index].id });
  };
  const liked = state.likedIds.includes(track.id);
  return (
    <div
      className="dashboard-row"
      style={{
        gap: "var(--ui-spacing)",
        height: "100%",
        paddingInline: "var(--pstdio-space-xl)",
        justifyContent: "space-between",
      }}
    >
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", flex: "1", minWidth: 0 }}>
        <Artwork track={track} />
        <div className="dashboard-stack" style={{ gap: 0, minWidth: 0 }}>
          <p
            className="dashboard-text-small"
            style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}
          >
            {track.title}
          </p>
          <p
            className="dashboard-text-caption"
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              color: "var(--ui-muted-foreground)",
              fontWeight: 400,
            }}
          >
            {track.artist}
          </p>
        </div>
        <SdkButton
          aria-label={liked ? "Unlike current track" : "Like current track"}
          data-size="xs"
          data-variant="ghost"
          onClick={() =>
            store.setState({
              likedIds: liked ? state.likedIds.filter((id) => id !== track.id) : [...state.likedIds, track.id],
            })
          }
        >
          <WorkbenchIcon name="Heart" color={liked ? "fg.success" : "fg.muted"} />
        </SdkButton>
      </div>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", flex: "1", justifyContent: "center" }}>
        <SdkButton aria-label="Previous track" data-variant="ghost" onClick={() => skip(-1)}>
          <WorkbenchIcon name="SkipBack" />
        </SdkButton>
        <SdkButton
          aria-label={state.playing ? "Pause" : "Play"}
          onClick={() => store.setState({ playing: !state.playing })}
          style={{ borderRadius: "9999px", backgroundColor: "var(--ui-foreground)", color: "var(--ui-background)" }}
        >
          <WorkbenchIcon name={state.playing ? "Pause" : "Play"} />
        </SdkButton>
        <SdkButton aria-label="Next track" data-variant="ghost" onClick={() => skip(1)}>
          <WorkbenchIcon name="SkipForward" />
        </SdkButton>
      </div>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", flex: "1", justifyContent: "end" }}>
        <SdkButton
          aria-label="Add current track to queue"
          data-variant="ghost"
          onClick={() =>
            store.setState({
              queueIds: state.queueIds.includes(track.id) ? state.queueIds : [...state.queueIds, track.id],
            })
          }
        >
          <WorkbenchIcon name="ListMusic" />
        </SdkButton>
        <WorkbenchIcon name="Volume2" color="fg.muted" />
      </div>
    </div>
  );
};
export const createBoomboxWorkbench = () => {
  const workbench = createWorkbench({
    defaultPage: homePage,
    initialSidePanelMode: "attached",
    defaultPanelOpenByRegionId: { side: true, secondary: true },
  });
  workbench.themes.register([boomboxTheme]);
  workbench.modes.registerMode({
    id: "boombox",
    label: "Boombox",
    canFullscreen: false,
    floatingPanels: "hidden",
    chrome: { nav: "boombox.nav", sidenav: false, activity: "boombox.rail" },
    resourceKinds: ["boombox.track"],
    regionSettings: {
      side: {
        size: { defaultPx: 288, minPx: 208, maxPx: 400 },
        showHeader: false,
        canClose: false,
        collapsible: false,
        floatable: false,
        movable: false,
        acceptsTabs: false,
      },
      secondary: {
        size: { defaultPx: 88, minPx: 88, maxPx: 88 },
        canClose: false,
        movable: false,
        acceptsTabs: false,
        collapsible: false,
        showHeader: false,
      },
    },
    activate: () => undefined,
  });
  workbench.views.registerView({
    id: "boombox.nav",
    title: "Boombox",
    body: { kind: "react", render: () => <BoomboxNav /> },
  });
  workbench.views.registerView({
    id: "boombox.rail",
    title: "Library",
    body: { kind: "react", render: ({ workbench }) => <BoomboxRail workbench={workbench} /> },
  });
  workbench.views.registerView({
    id: "boombox.playlist",
    title: "Lazy Sunday",
    body: { kind: "react", render: (input) => <Playlist input={input} /> },
  });
  workbench.views.registerView({
    id: "boombox.song-details",
    title: "Song details",
    body: { kind: "react", render: (input) => <SongDetails workbench={input.workbench} /> },
  });
  workbench.modePlacements.registerPlacement({
    id: "boombox.song-details",
    ref: { extensionId: "preview.showcases", kind: "placement", id: "boombox.song-details" },
    modeId: "boombox",
    region: "side",
    item: { kind: "view", presence: "fixed", view: { kind: "view", id: "boombox.song-details" } },
  });
  workbench.views.registerView({
    id: "boombox.player",
    title: "Player",
    body: { kind: "react", render: (input) => <Player workbench={input.workbench} /> },
  });
  workbench.modePlacements.registerPlacement({
    id: "boombox.player",
    ref: { extensionId: "preview.showcases", kind: "placement", id: "boombox.player" },
    modeId: "boombox",
    region: "secondary",
    item: {
      kind: "view",
      presence: "fixed",
      view: {
        kind: "view",
        id: "boombox.player",
      },
    },
  });
  workbench.pages.registerPage({
    id: "boombox.home",
    ref: homePage,
    title: "Lazy Sunday",
    path: "boombox",
    params: { selection: { type: "string" } },
    modeId: "boombox",
    main: {
      kind: "view",
      presentation: "page",
      view: {
        kind: "view",
        id: "boombox.playlist",
      },
      cardinality: "one",
    },
    slots: [],
  });
  workbench.pageLocations.switchProject("preview-boombox");
  workbench.pageLocations.navigate({ kind: "page", page: homePage });
  return workbench;
};
