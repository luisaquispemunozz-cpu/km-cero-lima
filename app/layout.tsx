import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KM Cero Lima | Inscripciones 5K y 10K",
  description: "Consulta la apertura de inscripciones y reserva un cupo para la carrera de demostración KM Cero Lima.",
  icons: { icon: "/marca.png" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-PE">
      <body>{children}</body>
    </html>
  );
}
