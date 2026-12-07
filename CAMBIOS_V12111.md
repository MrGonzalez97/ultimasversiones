# Zombie-nvenidos v1.21.11 — Equipamiento e inventario

- Se reconstruyeron 72 celdas de 32×32 para HUD, inventario y menús, indexadas 0–71.
- Se reconstruyeron 72 celdas independientes de 64×64 para el objeto equipado, SIN brazo añadido para evitar duplicaciones con las animaciones del jugador.
- Fuentes: atlas_de_objetos_pixel_art_para_inventario.png para los objetos completos y atlas_de_objetos_equipados_en_pixel_art.png como referencia visual y de puntos de agarre. Ambos originales se preservan dentro de assets/items/.
- El arma no gira hacia weaponAngle: el signo horizontal determina espejo izquierda/derecha, manteniendo las animaciones de cuerpo, retroceso y otras acciones mediante desplazamientos breves.
- Se bajaron ligeramente los puntos de agarre respecto de la versión anterior, con ajustes específicos para cuchillo, bate, hacha, sartén, pistola, escopeta, metralleta, palanca, katana, hoz y regadera.
- Función de render compartida por modo local, anfitrión, invitado e interiores de granero y depósito.
- Los cambios son exclusivamente visuales; no alteran colisiones, municiones, alcances ni daño.
