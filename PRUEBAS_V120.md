# Pruebas v1.20

- `node --check` del JavaScript incrustado y de `server.js`: correcto.
- Inicio de Supervivencia en Chromium: correcto (generación de zombis y carga de sprites).
- Pistola: disparo y descuento de munición antes de eliminar un animal alcanzado: correcto.
- Pistola descargada: no mata al animal: correcto.
- Carne: 0 unidades antes de 6 segundos; aparece una vez al finalizar la animación: correcto.
- Escopeta: cuatro trayectorias a −30, −10, +10 y +30 grados, cinco animales abatidos en rayos de prueba, incluidos dos en el mismo: correcto.
- Cambio de dirección a izquierda al atacar hacia la izquierda: correcto.
- Entrada a granero y depósito desde sus puertas reales, sin errores de JavaScript: correcto.
- HTML local e index.html de Render: hash idéntico.
- Servidor y cooperativo entre dos dispositivos: lógica revisada, prueba de conexión simultánea pendiente. El paquete requiere `npm install` antes de iniciar el servidor en un entorno sin dependencias.

No se deben interpretar las pruebas aisladas como una verificación exhaustiva de todos los sistemas del juego.
