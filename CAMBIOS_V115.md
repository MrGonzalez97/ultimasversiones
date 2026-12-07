# Zombie-nvenidos v1.15 — protagonista animado

- Se integra el atlas 1024x384 PNG RGBA de 96 fotogramas (4 direcciones × 6 acciones × 4 cuadros).
- Escala visual actual conservada (64×104 unidades en el render existente) y ancla de pies a 60/64.
- No se modifican radio de colisión, movimiento, tamaño de puertas ni animaciones de zombis.
- Las armas siguen dibujándose por separado desde `itemHand`, una sola vez.
- Interior de granero y depósito y jugadores cooperativos utilizan el mismo atlas.
- El servidor retransmite animación y posición dentro del granero/depósito para jugadores remotos.
- Se añade la animación corporal de recarga al sonido y acciones ya existentes.
- La imagen se incrusta en index.html para garantizar identidad local/online y se incluye como recurso separado editable.
- Nota: las poses siguen siendo las propuestas gráficas previas; revisar continuidad en juego.
