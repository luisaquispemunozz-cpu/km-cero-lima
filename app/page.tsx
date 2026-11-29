import { CalendarDays, Clock3, MapPin } from "lucide-react";
import { cookies } from "next/headers";
import Image from "next/image";
import { RegistrationPanel } from "@/components/registration-panel";
import { formatRaceDate, raceDate, raceDistances } from "@/lib/race";
import { demoOpeningCookie, getRaceStatus } from "@/lib/race-server";

export default async function Home() {
  const cookie = (await cookies()).get(demoOpeningCookie)?.value;
  const race = await getRaceStatus(cookie);

  return (
    <>
      <a href="#inscripcion" className="skip-link">Ir a inscripciones</a>
      <header className="site-header">
        <div className="wrap header-content">
          <a href="#inicio" className="brand" aria-label="KM Cero Lima, inicio">
            <span className="brand-mark" aria-hidden="true" />
            <span><strong>KM CERO</strong><small>LIMA, PERÚ</small></span>
          </a>
          <nav aria-label="Navegación principal">
            <a href="#inscripcion" aria-current="location">Inscripción</a>
            <a href="#distancias">Distancias</a>
            <a href="#preguntas">Preguntas</a>
          </nav>
          <span className="local-time"><Clock3 size={16} aria-hidden="true" /> Hora de Lima</span>
        </div>
      </header>

      <main className="wrap" id="inicio">
        <div className="hero">
          <section className="race-poster" aria-labelledby="race-name">
            <Image src="/carrera.jpg" alt="" unoptimized fetchPriority="high" width={1500} height={1000} className="poster-image" />
            <div className="poster-content">
              <p className="poster-location"><MapPin size={16} aria-hidden="true" /> Costa Verde, Lima</p>
              <div>
                <h1 id="race-name">KM CERO<br /><span>LIMA.</span></h1>
                <p className="poster-distances">Carrera 5K y 10K</p>
              </div>
              <div className="poster-date">
                <CalendarDays size={19} aria-hidden="true" />
                <time dateTime={raceDate.toISOString()}>{formatRaceDate(raceDate)}</time>
              </div>
            </div>
          </section>

          <RegistrationPanel initial={race} />
        </div>

        <section className="distances" id="distancias" aria-labelledby="distance-title">
          <h2 id="distance-title">Las distancias</h2>
          {raceDistances.map((distance) => (
            <div className="distance-summary" key={distance.id}>
              <strong>{distance.label}</strong>
              <p>{distance.description}</p>
            </div>
          ))}
        </section>

        <section className="faq" id="preguntas" aria-labelledby="faq-title">
          <h2 id="faq-title">Preguntas frecuentes</h2>
          <div>
            <details>
              <summary>¿Debo recargar la página al llegar la hora?</summary>
              <p>Deja abierta la página. Cuando el servidor confirme la apertura, aparecerá el formulario de inscripción.</p>
            </details>
            <details>
              <summary>¿Cuándo queda reservado mi cupo?</summary>
              <p>Tu cupo queda reservado cuando el sistema muestra el código de confirmación. Puedes inscribirte en una sola distancia con el mismo correo.</p>
            </details>
            <details>
              <summary>¿La inscripción tiene algún costo?</summary>
              <p>KM Cero Lima es un evento ficticio para demostrar el registro. La inscripción de prueba es gratuita.</p>
            </details>
          </div>
        </section>
      </main>

      <footer className="wrap site-footer">
        <span>KM Cero Lima · Proyecto académico</span>
        <a href="https://unsplash.com/photos/people-running-in-city-marathon-oBKIv7_zP2g">Foto de Marc Kleen en Unsplash</a>
      </footer>
    </>
  );
}
