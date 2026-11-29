# KM Cero Lima

Portal de inscripciones para una carrera ficticia de 5K y 10K. La sala de espera muestra la hora de apertura en Lima y se convierte en un formulario cuando el servidor confirma que llegó la hora. La reserva devuelve un código y descuenta un cupo en la distancia elegida.

## Vista previa local

Con Node.js 22 o posterior y npm, ejecuta desde esta carpeta:

    npm ci
    npm run dev

Abre http://localhost:3000. Sin configurar Supabase, el servidor de desarrollo usa una demostración local con los cupos en memoria. La apertura de ejemplo es al mediodía de Lima. Pulsa **Simular apertura en 15 segundos** para probar el cambio de estado en ese navegador y **Usar datos de prueba** para llenar el formulario con un correo ficticio. Los cupos de este modo se restauran al reiniciar el servidor.

## Configuración de Supabase

1. Crea un proyecto y ejecuta una vez [la migración SQL](supabase/migrations/001_km_cero_lima.sql) desde el SQL Editor. Crea el evento y sus dos distancias con 150 y 100 cupos.
2. Copia [.env.example](.env.example) a .env.local. Añade la URL del proyecto y la clave de servidor que empieza por sb_secret_. Las dos variables se leen únicamente en el servidor.
3. Reinicia la aplicación. El horario, los cupos y las inscripciones se leen y escriben en Supabase.

La migración configura la primera apertura para el **13 de diciembre de 2026 a las 12:00 del mediodía en Lima**. Para ensayar con otra fecha, ajusta este valor en el SQL Editor del proyecto de pruebas:

    update public.kcl_events
    set opens_at = '2026-12-13 12:00:00-05'
    where slug = 'km-cero-lima';

La portada muestra una fecha de carrera independiente del horario de inscripción. Cambia raceDate en [lib/race.ts](lib/race.ts) si quieres ajustarla. Los cupos se configuran en kcl_distances. Cada correo admite una sola inscripción por evento. La reserva y el descuento de un cupo se ejecutan en la misma transacción.

## Publicación en Vercel

1. Importa el repositorio en Vercel. Este proyecto se publica desde su propio repositorio. En Root Directory usa **./**.
2. Revisa que el preset sea **Next.js** y copia SUPABASE_URL y SUPABASE_SECRET_KEY a las variables de entorno de Vercel.
3. Despliega y comprueba que aparezca el horario que configuraste en Supabase.

La compilación local se ejecuta con npm run build. Cuando Vercel no dispone de las credenciales, la página informa que el registro no está disponible.

- [Funciones de Vercel para Next.js](https://vercel.com/docs/functions/functions-api-reference)
- [Claves de API de Supabase](https://supabase.com/docs/guides/getting-started/api-keys)

## Diseño

- Marca y símbolo originales de KM Cero Lima.
- El acento #C4FB6D se eligió en [la colección Neon Green de Color Hunt](https://colorhunt.co/palettes/neon-green).
- Fotografía ilustrativa de [Marc Kleen en Unsplash](https://unsplash.com/photos/people-running-in-city-marathon-oBKIv7_zP2g).
- Familias Barlow Condensed y DM Sans incluidas con sus licencias en [public/fonts](public/fonts).

## Pruebas de calidad

La suite usa la compilación de producción de la web y un clúster PostgreSQL temporal. Aplica la misma migración que se usa en Supabase. Un adaptador HTTP local reproduce las dos llamadas de la API que usa el proyecto. Cada ejecución carga correos ficticios en un entorno separado de la web de demostración y de cualquier proyecto Supabase existente.

Para ejecutar todo desde esta carpeta:

    npm ci
    npx playwright install chromium
    npm run qa

En Windows también puedes usar Edge ya instalado. Define $env:KCL_BROWSER = 'msedge' en PowerShell antes de ejecutar los comandos de Playwright.

| Comando | Verificación | Evidencia |
| --- | --- | --- |
| npm run lint:report | Análisis estático con ESLint | reports/eslint.json |
| npm run test:coverage | Jest valida los datos de inscripción y el contador | reports/coverage/index.html |
| npm run build | Compilación de producción de Next.js y revisión de tipos | Salida de compilación |
| npm run test:e2e | Playwright verifica apertura, confirmación, duplicados, reintentos, permisos y vista móvil | reports/playwright/index.html |
| npm run test:load | 20 solicitudes simultáneas por los últimos 3 cupos de 5K | reports/concurrencia.md y reports/concurrencia.json |

Ejecuta npm run build antes de las pruebas de navegador y concurrencia si las corres por separado. La cobertura de Jest se refiere a las reglas de inscripción y cuenta regresiva en lib/registration-rules.ts. El informe de carga registra las confirmaciones, los rechazos esperados, los errores inesperados, los registros persistidos y el p95. Su umbral de laboratorio es de 2500 ms.

### Calidad 4.0

El caso CP-IA-01 se diseñó con apoyo de IA para comprobar que cambiar de distancia y usar mayúsculas en el correo no permita una segunda inscripción. En la primera ejecución, el selector de alerta también encontró el anunciador de navegación de Next.js. Se acotó la verificación al formulario. El resultado se contrasta con el mensaje al usuario y con el conteo de reservas en PostgreSQL.

### Ejecución continua

El [flujo de GitHub Actions](.github/workflows/kcl-quality.yml) ejecuta análisis estático, pruebas unitarias, compilación, pruebas de navegador y concurrencia. GitHub Actions adjunta los reportes a la ejecución. Vercel puede desplegar el mismo proyecto desde el repositorio con las variables de Supabase. Mantén separadas las evidencias de una ejecución local y las de una ejecución en un entorno en la nube.
