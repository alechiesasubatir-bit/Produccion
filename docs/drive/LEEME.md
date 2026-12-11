# Instalar el script que sube los PDF a Drive

Se hace una sola vez, con la cuenta de Google dueña de las carpetas de Drive.

1. Entrá a https://script.google.com y tocá **Nuevo proyecto**.
2. Borrá lo que viene escrito y pegá todo el contenido del archivo `subir-drive.gs`.
3. Guardá el proyecto: tocá el ícono del disquete (o apretá **Ctrl+S**).
4. En el menú de la izquierda, al lado de **Servicios**, tocá el **+**, elegí **Drive API** y tocá **Agregar**. Dejá la versión **v2** y el identificador **Drive**.
5. Tocá la rueda **Configuración del proyecto**, bajá hasta **Propiedades del script** y tocá **Agregar propiedad de script**.
6. En **Propiedad** escribí `CLAVE` y en **Valor** pegá la clave que te pasé. Guardá. **Este paso es obligatorio**: sin la clave el script rechaza todos los pedidos y no se sube nada.
7. Arriba a la derecha tocá **Implementar** y después **Nueva implementación**.
8. En el engranaje elegí **Aplicación web**.
9. En **Ejecutar como** poné **Yo**. En **Quién tiene acceso** poné **Cualquier usuario**.
10. Tocá **Implementar**. Google va a pedir autorización: elegí tu cuenta. Va a aparecer un aviso de que la app **no está verificada** o **no es segura**: es normal, porque el script es tuyo y no pasó por la revisión de Google. Tocá **Configuración avanzada** (o **Avanzado**), después **Ir a (nombre del proyecto) (no seguro)** y por último **Permitir**.
11. Copiá la **URL de la aplicación web** que aparece y pasámela.

Si más adelante cambiás el código, hay que hacer **Implementar > Administrar implementaciones > Editar > Nueva versión** para que tome los cambios (la URL no cambia).
