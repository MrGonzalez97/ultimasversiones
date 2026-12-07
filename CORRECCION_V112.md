# Zombie-nvenidos v1.12 — corrección del motor

Se repararon tres consultas a `interiorActive` realizadas desde el motor general (IA zombi y render del jugador). Esa variable era privada del módulo AGR y provocaba `ReferenceError: interiorActive is not defined`. Ahora se consulta mediante `AGR.isInsideBuilding()` expuesto por el módulo agrícola, preservando el comportamiento de los interiores sin detener el motor de juego.

Compruebe en una partida nueva la aparición de zombis, desplazamiento, ataque y la entrada/salida del granero y depósito.
