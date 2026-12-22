# egibide-vr

## Cambio de alumno

Al finalizar la partida aleatoria, se puede guardar la puntuación desde el navegador de las gafas. Para volver a elegir salas, el docente pulsa **Activar mandos** y, una vez en VR, suelta ambos mandos y mantiene pulsados los dos gatillos y los dos agarres durante tres segundos.

Si la pantalla del resultado no tiene escena VR, el botón abre el Nexo conservando el resultado; allí hay que pulsar **Activar mandos** de nuevo. Los datos del formulario que aún no se hayan enviado no se conservan al cambiar de página.

Esta combinación evita reinicios accidentales, pero no es una contraseña ni impide acceder a la web por otros medios. El navegador debe admitir la entrada de texto y WebXR con mandos compatibles con `xr-standard`; no hay alternativa de teclado.

Las nuevas partidas duran 10 minutos y suman 200 puntos por sala superada; saltar una sala resta 50 puntos. Las puntuaciones ya guardadas no se modifican.

## Presencia multijugador

Al completar, saltar o salir de una sala se retira la presencia del jugador. Si se pierde la conexión sin avisar, los demás ocultan su avatar tras unos 25 segundos sin recibir actualizaciones. Al volver a conectarse se publica su posición actual.