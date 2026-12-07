# Zombie-nvenidos v1.20 — Animaciones y animales

- Katana: girada 90° en sentido horario en los atlas de inventario, mano, suelo, HUD y animación.
- Al atacar/clickear, el personaje cambia a su vista horizontal izquierda/derecha según el objetivo; lo mismo se aplica a la mano, al interior de granero/depósito y a las poses cooperativas.
- La escala gráfica del personaje y los seis ciclos de animación se reduce al 80% de la anterior (1.20 a 0.96). Colisiones, movimiento y sprites fuente permanecen intactos.
- Animales: ya no mueren por hacer clic cerca. Un impacto válido del proyectil o del arma mata al animal; las escopetas aplican cada perdigón y atraviesan los animales alcanzados, sin bajas duplicadas. La disparada, la animación, el ruido y el consumo de munición ocurren primero.
- La carne se genera seis segundos después de la muerte, cuando acaba la representación animada del animal. La espera queda guardada en el estado del mundo para evitar duplicaciones al recargar una partida.
- En cooperativo, los invitados envían impactos de animales al anfitrión, que confirma y publica el nuevo estado.
- Los muebles de granero/depósito conservan sus gráficos originales y ahora usan dimensiones de dibujo constantes en unidades del mundo, escaladas con el zoom, sin estirarse a fracciones del tamaño de la fachada.
- HTML local e index.html del servidor se generan del mismo archivo.

## Nota de mantenimiento
El disparo de invitado se envía al anfitrión después de emitir la pose con el arma equipada. El servidor valida arma y estado del invitado, permite impactos simultáneos sobre objetivos diferentes, y bloquea solicitudes duplicadas sobre el mismo animal en una ventana breve.
