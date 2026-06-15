import { SAMPLE_CONTRACT_ID } from "../lib/selfhost";

export default function HomePage() {
  return (
    <main style={{
      minHeight: "100svh",
      display: "grid",
      placeItems: "center",
      padding: 24,
      color: "white",
      background: "#0b0520",
      fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    }}>
      <section style={{
        width: "min(560px, 100%)",
        border: "1px solid rgba(255,255,255,.14)",
        borderRadius: 12,
        padding: 24,
        background: "rgba(17,24,39,.9)"
      }}>
        <h1 style={{ margin: "0 0 10px", fontSize: 34 }}>Moonshot self-host rebuild</h1>
        <p style={{ color: "rgba(255,255,255,.66)", lineHeight: 1.55 }}>
          Local token data, local vote renderer, local frame, and local Open Graph image generator.
        </p>
        <p>
          <a style={{ color: "#f59e0b", fontWeight: 800 }} href={`/vote/${SAMPLE_CONTRACT_ID}`}>Open sample vote</a>
        </p>
      </section>
    </main>
  );
}
