# egibide-vr

## Cambio de alumno

Al finalizar la partida aleatoria, se puede guardar la puntuación desde el navegador de las gafas. Para volver a elegir salas, el docente pulsa **Activar mandos** y, una vez en VR, suelta ambos mandos y mantiene pulsados los dos gatillos y los dos agarres durante tres segundos.

Si la pantalla del resultado no tiene escena VR, el botón abre el Nexo conservando el resultado; allí hay que pulsar **Activar mandos** de nuevo. Los datos del formulario que aún no se hayan enviado no se conservan al cambiar de página.

En móvil, tras salir del modo VR con la X y volver a la pantalla de resultados, el docente mantiene tres dedos sobre la pantalla durante cinco segundos para iniciar otra partida. Hay que guardar antes la puntuación si se desea conservarla en el ranking.

Estas combinaciones evitan reinicios accidentales, pero no son contraseñas ni impiden acceder a la web por otros medios. La combinación de mandos requiere WebXR y mandos compatibles con `xr-standard`; no hay alternativa de teclado.

Las nuevas partidas duran 10 minutos y suman 200 puntos por sala superada; saltar una sala resta 50 puntos. Las puntuaciones ya guardadas no se modifican.

## Presencia multijugador

Al completar, saltar o salir de una sala se retira la presencia del jugador. Si se pierde la conexión sin avisar, los demás ocultan su avatar tras unos 25 segundos sin recibir actualizaciones. Al volver a conectarse se publica su posición actual.