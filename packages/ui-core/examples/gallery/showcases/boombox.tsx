import { Button, EmptyState, IconButton, ListRowButton, Separator, ValueSlider } from "@pstdio/ui-core/components";
import { Panel, ToolbarSpacer, Workbench, WorkbenchScrollPanel, WorkbenchToolbar } from "@pstdio/ui-core/workbench";
import { AudioLines, Disc3, Heart, ListMusic, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { useState } from "react";
import { boomboxTracks } from "./boombox-data";
import { clockTime, useRecordPlayer } from "./boombox-player";

const tracks = boomboxTracks;
const Cover = ({ index, large = false }: { index: number; large?: boolean }) => (
  <div aria-hidden="true" className={`record-cover sleeve-${index}`} data-large={large || undefined}>
    <i />
    <b>{tracks[index].album}</b>
    <small>BB / 00{index + 1}</small>
  </div>
);
export const BoomboxApp = () => {
  const [liked, setLiked] = useState<string[]>(["paper-moon"]);
  const [favorites, setFavorites] = useState(false);
  const [queue, setQueue] = useState<number[]>([]);
  const takeNext = (current: number) => {
    const next = queue[0] ?? (current + 1) % tracks.length;
    setQueue((values) => values.slice(1));
    return next;
  };
  const player = useRecordPlayer(takeNext);
  const track = tracks[player.index];
  const like = (id: string) =>
    setLiked((ids) => (ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]));
  const next = () => player.play(takeNext(player.index));
  const collection = tracks.map((t, i) => ({ ...t, i })).filter((t) => !favorites || liked.includes(t.id));
  return (
    <Workbench
      label="Boombox workbench"
      mode={{
        canFullscreen: false,
        regionSettings: {
          side: { canClose: false, showHeader: false, floatable: false, movable: false },
          bottom: { canClose: false, movable: false },
        },
      }}
      activity={{
        label: "Library",
        size: 48,
        minSize: 48,
        maxSize: 48,
        resizable: false,
        collapsible: false,
        positions: [],
        content: (
          <nav className="record-rail" aria-label="Library">
            <Disc3 size={24} />
            <IconButton
              data-variant="ghost"
              aria-label="Playlist"
              aria-pressed={!favorites}
              onClick={() => setFavorites(false)}
            >
              <ListMusic aria-hidden="true" />
            </IconButton>
            <IconButton
              data-variant="ghost"
              aria-label="Liked songs"
              aria-pressed={favorites}
              onClick={() => setFavorites(true)}
            >
              <Heart aria-hidden="true" />
            </IconButton>
          </nav>
        ),
      }}
      main={
        <WorkbenchScrollPanel
          label="Playlist"
          header={
            <WorkbenchToolbar bordered>
              <Disc3 aria-hidden="true" />
              <strong>Boombox</strong>
              <ToolbarSpacer />
              <span>Record collection</span>
            </WorkbenchToolbar>
          }
        >
          <div className="record-hero">
            <div className="record-poster" aria-hidden="true">
              <i />
              <strong>
                LAZY
                <br />
                SUNDAY
              </strong>
              <small>VOL. 01</small>
            </div>
            <div className="studio-stack">
              <span className="studio-micro">Ari Park’s playlist</span>
              <h1>{favorites ? "Liked songs" : "Lazy Sunday"}</h1>
              <p className="studio-muted">{collection.length} tracks · Warm electronics</p>
              <Button disabled={!collection.length} onClick={() => player.play(collection[0].i)}>
                <Play size={14} /> Play collection
              </Button>
            </div>
          </div>
          <div className="record-tracks">
            {collection.map(({ id, i, title, artist, album, duration }) => (
              <div key={id} className="record-row" data-current={i === player.index || undefined}>
                <ListRowButton
                  className="record-track"
                  aria-label={`Play ${title} by ${artist}`}
                  onClick={() => player.play(i)}
                >
                  <span className="record-index">
                    {i === player.index ? <AudioLines size={14} /> : String(i + 1).padStart(2, "0")}
                  </span>
                  <Cover index={i} />
                  <span>
                    <strong>{title}</strong>
                    <small>{artist}</small>
                  </span>
                </ListRowButton>
                <span className="record-album">{album}</span>
                <IconButton
                  data-variant="ghost"
                  aria-label={`${liked.includes(id) ? "Unlike" : "Like"} ${title}`}
                  aria-pressed={liked.includes(id)}
                  onClick={() => like(id)}
                >
                  <Heart aria-hidden="true" />
                </IconButton>
                <time>{duration}</time>
              </div>
            ))}
            {!collection.length && <EmptyState>Like a track to add it here.</EmptyState>}
          </div>
        </WorkbenchScrollPanel>
      }
      side={{
        label: "Song details",
        size: 272,
        minSize: 190,
        maxSize: 360,
        content: (
          <WorkbenchScrollPanel label="Song details">
            <div className="studio-section record-details">
              <span className="studio-micro">Now playing</span>
              <Cover index={player.index} large />
              <div>
                <h2>{track.title}</h2>
                <p>{track.artist}</p>
                <small className="studio-muted">
                  {track.album} · {track.duration}
                </small>
              </div>
              <Separator />
              <div className="studio-row">
                <ListMusic size={15} />
                <strong>Up next</strong>
              </div>
              {(queue.length ? queue : [(player.index + 1) % tracks.length]).map((i, n) => (
                <ListRowButton
                  key={`${i}-${n}`}
                  className="record-track"
                  onClick={() => {
                    player.play(i);
                    setQueue((values) => values.slice(n + 1));
                  }}
                >
                  <Cover index={i} />
                  <span>
                    <strong>{tracks[i].title}</strong>
                    <small>{tracks[i].artist}</small>
                  </span>
                </ListRowButton>
              ))}
              <Button data-variant="outline" onClick={() => setQueue((values) => [...values, player.index])}>
                Queue this track
              </Button>
            </div>
          </WorkbenchScrollPanel>
        ),
      }}
      bottom={{
        label: "Bottom panel",
        size: 92,
        minSize: 92,
        maxSize: 92,
        resizable: false,
        collapsible: false,
        content: (
          <Panel aria-label="Player">
            <div className="record-player">
              <Cover index={player.index} />
              <div>
                <strong>{track.title}</strong>
                <small>{track.artist}</small>
              </div>
              <div className="record-transport">
                <IconButton
                  data-variant="ghost"
                  aria-label="Previous track"
                  onClick={() => player.play((player.index + tracks.length - 1) % tracks.length)}
                >
                  <SkipBack aria-hidden="true" />
                </IconButton>
                <IconButton data-variant="ghost" aria-label={player.playing ? "Pause" : "Play"} onClick={player.toggle}>
                  {player.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                </IconButton>
                <IconButton data-variant="ghost" aria-label="Next track" onClick={next}>
                  <SkipForward aria-hidden="true" />
                </IconButton>
              </div>
              <div className="record-progress">
                <time>{clockTime(player.elapsed)}</time>
                <ValueSlider
                  className="studio-scrubber"
                  label="Playback position"
                  min={0}
                  max={player.duration - 1}
                  value={Math.floor(player.elapsed)}
                  onChange={player.seek}
                />
                <time>{track.duration}</time>
              </div>
            </div>
          </Panel>
        ),
      }}
    />
  );
};
