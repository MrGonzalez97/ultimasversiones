# Zombie-nvenidos v1.13 — correcciones de estabilidad y daño

- Recuperadas desde v1.04 las imágenes PNG dañadas `policeLot` (exterior de comisaría) y `seeds_trigo`.
- Un único algoritmo de daño continuo a vehículos bajo ataque: **5 puntos de condición por segundo por vehículo**; se eliminó el daño adicional duplicado de la sirena policial.
- Al llegar a 0, el vehículo se incendia usando la mecánica de incendio existente y prende fuego a los zombis próximos.
- Contacto directo del jugador con fuego activo: **2 puntos de vida por segundo**. Se calcula localmente por cada jugador, incluso en cooperativo (anfitrión e invitado); el anfitrión sigue siendo responsable del mundo y los zombis.
- Misma fuente `index.html` usada para el HTML local y la PWA publicada. Caché y manifest 1.13.

## Alcance de las pruebas
- Auditoría de imágenes incrustadas con decodificación completa: 126/126 válidas. Se revisaron también los PNG externos.
- Revisión de sintaxis del juego y del servidor.
- Prueba de arranque y simulaciones en navegador de prueba sobre HTML inyectado en un documento temporal; se comprobaron Supervivencia, Creativo, comisaría, hospital, estación, estacionamiento, las cuatro parcelas agrícolas y entrada/salida de granero y depósito sin excepciones de JavaScript. Se verificó 5 puntos/segundo de daño a vehículo, incendio al quedar destruido y 2 puntos/segundo de daño de fuego para jugador local e invitado. Esto **no** equivale a una prueba de navegador contra Render.
- La prueba multijugador en dos dispositivos reales y todas las actividades anteriores siguen pendientes de confirmación.

## Actualización de la app instalada
Subir todos los archivos del ZIP a la raíz de GitHub/Render. Recargar la web y reiniciar el instalable. Si continúa mostrando una versión anterior, revisar el Service Worker y la caché antes de borrar datos de la aplicación; desinstalar puede borrar partidas locales.
