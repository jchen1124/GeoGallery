import { useEffect, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import Dialog from "@mui/material/Dialog";
import ArrowOutward from "@mui/icons-material/ArrowOutward";
import ArrowBack from "@mui/icons-material/ArrowBack";
import ArrowForward from "@mui/icons-material/ArrowForward";
import Refresh from "@mui/icons-material/Refresh";
import Check from "@mui/icons-material/Check";
import Close from "@mui/icons-material/Close";
import OpenInFull from "@mui/icons-material/OpenInFull";
import PlaceOutlined from "@mui/icons-material/PlaceOutlined";
import Map, { Marker } from "react-map-gl/mapbox";
import logo from "../assets/logo2.jpg";
import { useAuth } from "../context/AuthContext";
import { useAdminAccess } from "../hooks/useAdminAccess";
import { useReviewQueue, type Submission } from "../hooks/useReviewQueue";
import { getAddressFromCoords } from "../utils/geocoding";
import "../styles/HomePage.css";
import "../styles/AdminDashboard.css";

function dateLabel(value: string | null, withTime = false) {
  if (!value || Number.isNaN(Date.parse(value))) return "Unknown";
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium", timeStyle: withTime ? "short" : undefined,
  });
}

export default function AdminDashboard() {
  const { user, loading } = useAuth();
  const access = useAdminAccess(user?.id);
  if (!loading && !user) return <Navigate to="/" replace state={{ returnToAdmin: true }} />;
  if (access === "denied") return <Navigate to="/map" replace />;

  return (
    <main className="landing-container review-page">
      <header className="landing-nav">
        <Link className="landing-brand" to="/" aria-label="GeoGallery home">
          <img className="landing-brand-logo" src={logo} alt="" />
          GeoGallery
        </Link>
        <Link to="/map" className="nav-signin-button">Back to map <ArrowOutward /></Link>
      </header>
      {access === "allowed" && user ? <ReviewQueue key={user.id} /> : (
        <section className="review-message" role="status">
          {access === "error" ? <>
            <h1>Couldn’t verify access.</h1>
            <button className="nav-signin-button" onClick={() => window.location.reload()}>Try again</button>
          </> : "Checking access…"}
        </section>
      )}
    </main>
  );
}

function ReviewQueue() {
  const { posts, post, index, select, load, decide, loading, more, denied, error, decision } = useReviewQueue();
  const currentThumb = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLDivElement>(null);
  const busy = loading || !!decision;
  useEffect(() => {
    const thumb = currentThumb.current;
    const strip = thumb?.parentElement;
    if (thumb && strip) {
      strip.scrollLeft = thumb.offsetLeft - (strip.clientWidth - thumb.offsetWidth) / 2;
    }
    const bar = navigation.current;
    if (bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: "start" });
  }, [post?.id]);

  if (denied) return <Navigate to="/map" replace />;
  return (
    <div className="review-shell">
      <section className="review-title">
        <div>
          <p className="landing-kicker"><span className="landing-kicker-line" /> Administration</p>
          <h1 className="landing-title">Review queue<span>.</span></h1>
        </div>
        <div className="review-toolbar">
          {!loading && (posts.length > 0 || (!error && !more)) && (
            <span role="status"><i className="landing-live-dot" />{posts.length}{more && "+"} pending</span>
          )}
          <button className="review-icon" aria-label="Refresh queue" title="Refresh queue"
            disabled={busy} onClick={() => void load()}><Refresh /></button>
        </div>
      </section>

      {error && <div className="review-error" role="alert">{error}
        <button className="guest-link" disabled={busy} onClick={() => void load()}>Refresh</button>
      </div>}
      {post ? <>
        <div className="review-navigation" ref={navigation}>
          <span className="review-label">Submission &nbsp; / &nbsp; #{post.id}</span>
          <div>
            <button className="review-icon" aria-label="Previous submission"
              disabled={busy || index === 0} onClick={() => select(posts[index - 1].id)}><ArrowBack /></button>
            <span>{index + 1} / {posts.length}{more && "+"}</span>
            <button className="review-icon" aria-label="Next submission"
              disabled={busy || index === posts.length - 1} onClick={() => select(posts[index + 1].id)}><ArrowForward /></button>
          </div>
        </div>
        <ReviewPost key={post.id} post={post} busy={busy} decision={decision}
          onDecision={decide} onRefresh={() => void load()} />
        <nav className="review-strip" aria-label="Pending submissions">
          {posts.map(item => (
            <button key={item.id} ref={item.id === post.id ? currentThumb : null}
              className="review-thumb" aria-label={`Review submission ${item.id}`}
              aria-current={item.id === post.id} disabled={busy} onClick={() => select(item.id)}>
              <img src={item.imageUrl} alt="" loading="lazy" />
              <span>#{item.id}</span>
            </button>
          ))}
          {more && <button className="nav-signin-button" disabled={busy}
            onClick={() => void load(posts.at(-1)?.id)}>Load more</button>}
        </nav>
      </> : loading ? <div role="status" className="review-message">Loading submissions…</div> :
        !error && !more && <section className="review-message">
          <svg className="review-globe" viewBox="0 0 160 130" aria-hidden="true" fill="none" stroke="currentColor">
            <g transform="rotate(-22 80 65)">
              <circle cx="80" cy="65" r="56" />
              <ellipse cx="80" cy="65" rx="31" ry="56" />
              <path d="M80 9v112M24 65h112M32 36q48 17 96 0M32 94q48-17 96 0" />
              <ellipse cx="80" cy="65" rx="78" ry="12" />
              <circle cx="147" cy="59" r="4" fill="#a44e39" stroke="none" />
            </g>
            <circle cx="80" cy="65" r="20" fill="#253432" stroke="none" />
            <path d="m71 65 6 6 12-13" stroke="white" strokeWidth="2" />
          </svg>
          <h2>All caught up.</h2>
          <p>New submissions will appear here for review.</p>
          <button className="guest-link" onClick={() => void load()}>Check for new posts</button>
        </section>}
      {!post && more && !loading && <button className="nav-signin-button" onClick={() => void load()}>Load next submissions</button>}
    </div>
  );
}

function ReviewPost({ post, busy, decision, onDecision, onRefresh }: {
  post: Submission;
  busy: boolean;
  decision?: "approve" | "reject";
  onDecision: (action: "approve" | "reject") => void;
  onRefresh: () => void;
}) {
  const [dialog, setDialog] = useState<"photo" | "reject" | "map" | null>(null);
  const [loaded, setLoaded] = useState("");
  const [failed, setFailed] = useState("");
  const [address, setAddress] = useState("");
  const { latitude, longitude } = post;
  const validLocation = Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude) <= 180;
  const canMap = validLocation && !!import.meta.env.VITE_MAPBOX_TOKEN;
  const coordinates = validLocation ?
    `${Math.abs(latitude).toFixed(4)}° ${latitude < 0 ? "S" : "N"}   ${Math.abs(longitude).toFixed(4)}° ${longitude < 0 ? "W" : "E"}` :
    "Invalid coordinates";

  useEffect(() => {
    if (!validLocation) return;
    let active = true;
    getAddressFromCoords(latitude, longitude).then(result => {
      if (active && result && !result.startsWith("Location lookup paused")) setAddress(result);
    }).catch(() => { /* Coordinates remain available when geocoding fails. */ });
    return () => { active = false; };
  }, [latitude, longitude, validLocation]);

  const ready = loaded === post.imageUrl;
  return (
    <article className="review-post">
      {failed === post.imageUrl ? (
        <div className="review-photo review-message">
          <p>Photo unavailable or preview expired.</p>
          <button className="guest-link" disabled={busy} onClick={() => { setFailed(""); onRefresh(); }}>Reload preview</button>
        </div>
      ) : (
        <button className="review-photo" disabled={!ready} onClick={() => setDialog("photo")} aria-label="Enlarge photo">
          <img src={post.imageUrl} alt={post.description || "Submitted photo"}
            onLoad={() => setLoaded(post.imageUrl)} onError={() => setFailed(post.imageUrl)} />
          {ready ? <span><OpenInFull /></span> : <span>Loading…</span>}
        </button>
      )}
      <div className="review-details">
        <div className="review-label"><PlaceOutlined /> Pinned location</div>
        <h2>{address || coordinates}</h2>
        <div className="review-location">
          {address && <span>{coordinates}</span>}
          {canMap && <button className="guest-link" onClick={() => setDialog("map")}>View map <ArrowOutward /></button>}
        </div>
        <p className="review-description">{post.description?.trim() || <em>No caption provided</em>}</p>
        <dl>
          <div><dt>Photo date</dt><dd>{dateLabel(post.photo_date)}</dd></div>
          <div><dt>Submitted</dt><dd>{dateLabel(post.created_at, true)}</dd></div>
          <div><dt>Uploader ID</dt><dd title={post.user_id ?? undefined}>{post.user_id || "Unknown"}</dd></div>
        </dl>
        <div className="review-actions">
          <button className="review-reject" disabled={busy} onClick={() => setDialog("reject")}>
            <Close /> {decision === "reject" ? "Deleting…" : "Reject"}
          </button>
          <button className="review-approve" disabled={busy || !ready || !validLocation}
            onClick={() => onDecision("approve")}>
            <Check /> {decision === "approve" ? "Approving…" : "Approve"}
          </button>
        </div>
      </div>
      <Dialog open={dialog !== null} onClose={() => !busy && setDialog(null)}
        aria-label={dialog === "reject" ? "Reject post" : dialog === "map" ? "Pinned location" : "Photo preview"}
        maxWidth={false} slotProps={{ paper: { className: "review-dialog" } }}>
        {dialog === "reject" ? (
          <div className="review-confirm">
            <h2>Reject post #{post.id}?</h2>
            <p>This permanently deletes the photo and its post details. You can’t undo this.</p>
            <div className="review-actions">
              <button autoFocus disabled={busy} onClick={() => setDialog(null)}>Cancel</button>
              <button className="review-delete" disabled={busy} onClick={() => {
                setDialog(null);
                onDecision("reject");
              }}>
                Reject & delete
              </button>
            </div>
          </div>
        ) : <>
          {dialog === "photo" && <img className="review-large" src={post.imageUrl} alt={post.description || "Submitted photo"} />}
          {dialog === "map" && <div className="review-map">
            <Map initialViewState={{ latitude, longitude, zoom: 13 }} mapStyle="mapbox://styles/mapbox/light-v11"
              mapboxAccessToken={import.meta.env.VITE_MAPBOX_TOKEN}>
              <Marker latitude={latitude} longitude={longitude} color="#a44e39" />
            </Map>
          </div>}
          <button className="review-icon review-close" onClick={() => setDialog(null)} aria-label="Close preview"><Close /></button>
        </>}
      </Dialog>
    </article>
  );
}
