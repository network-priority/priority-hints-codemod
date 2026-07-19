import Image from "next/image";
import Script from "next/script";
import heroPic from "../public/hero.jpg";

export default function HomePage() {
  return (
    <main>
      <section className="hero">
        <Image src={heroPic} alt="Product hero" width={1280} height={720} loading="lazy" />
      </section>
      <article>
        <img src="/img/diagram.png" alt="Architecture diagram" width="900" height="500" />
      </article>
      <footer>
        <img className="avatar" src="/img/user.png" alt="User avatar" width="48" height="48" />
      </footer>
      <Script src="https://cdn.example.com/analytics.js" />
    </main>
  );
}
