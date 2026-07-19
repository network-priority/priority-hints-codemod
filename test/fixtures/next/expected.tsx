import Image from "next/image";
import Script from "next/script";
import heroPic from "../public/hero.jpg";

export default function HomePage() {
  return (
    <main>
      <section className="hero">
        {/* priority hint added by priority-hints-codemod — see network-priority.com */}
        <Image src={heroPic} alt="Product hero" width={1280} height={720} priority />
      </section>
      <article>
        <img src="/img/diagram.png" alt="Architecture diagram" width="900" height="500" loading="lazy" decoding="async" />
      </article>
      <footer>
        <img className="avatar" src="/img/user.png" alt="User avatar" width="48" height="48" loading="lazy" decoding="async" fetchPriority="low" />
      </footer>
      {/* choose a next/script strategy (beforeInteractive | afterInteractive | lazyOnload) — see network-priority.com */}
      <Script src="https://cdn.example.com/analytics.js" />
    </main>
  );
}
