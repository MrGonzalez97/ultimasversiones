# Zombie-nvenidos v1.14 — animales y población de zombis

## Animales generados con huevos
- Los huevos se consumen **solo si** el animal aparece en una posición válida y libre.
- Los animales generados fuera de un corral permanecen allí (dejan de teletransportarse a corrales ajenos).
- Los animales generados con huevos tienen skins propias de su especie; mientras carga la imagen, aparece una silueta de respaldo para evitar que sean invisibles.
- Los cinco tipos de huevo se probaron en una partida automatizada. En cooperativo, los invitados solicitan la generación al anfitrión y solo consumen el huevo al recibir confirmación; este intercambio se probó por simulación, no con dos clientes reales.
- Se recupera la libertad de los animales existentes en partidas antiguas cuya posición está fuera del corral asignado.

## Zombis y rendimiento
- Límite de población **viva y simulada en el exterior**: 72 en solitario y 96 en cooperativo con anfitrión (las cifras se aplican en la lógica del anfitrión).
- Las nuevas oleadas solo se generan si quedan plazas libres. Cada tanda añade como máximo cinco zombis por parcela y hasta doce por exploración general.
- Los grupos de horda comunes que quedan lejos de todos los jugadores pasan a estar descargados; al acercarse a una parcela se generan nuevas hordas, fuera de la vista de los jugadores.
- Los zombis específicos de historias, interiores, comisaría y hospital se conservan y no se eliminan por el sistema de descarga de hordas.
- En partidas guardadas antiguas con un exceso de zombis, la población se reduce progresivamente al alejarse de los grupos, sin borrarlos delante del jugador.
- Mantiene la prohibición de generar zombis dentro de las cuatro parcelas agrícolas.

## Limitaciones de la comprobación
- Verificados: arranque Supervivencia/Creativo, decodificación de las cinco skins, cinco huevos, límite en recorrido de parcelas y ausencia de errores JS en pruebas automatizadas.
- La sesión cooperativa entre dispositivos reales necesita prueba adicional. La versión offline y el index.html online son idénticos.
