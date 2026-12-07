# Zombie-nvenidos v1.21 — Escala del protagonista

- Tamaño visual del protagonista aumentado un 15% respecto de la v1.20, de 0.96 a 1.104.
- La escala es exactamente la misma para abajo, arriba, izquierda y derecha y para todas las animaciones.
- Los 16 fotogramas de caminata se verificaron: todos muestran una figura completa de 57 píxeles visibles de alto dentro de un lienzo de 64 × 64, con pies en la misma altura y sin píxeles cortados en los bordes.
- El personaje mantiene el punto de anclaje en los pies; no cambiaron el tamaño de colisión, velocidad, pasillos ni puertas.
- Los jugadores locales, anfitriones e invitados comparten la misma función de dibujo; también se aplica en el granero y depósito.
- Las armas y herramientas siguen siendo una capa aparte con offsets ajustados a la nueva escala del cuerpo.
- Los archivos HTML local y online se generan desde la misma fuente, y se actualizan el manifiesto y service worker a v1.21.
