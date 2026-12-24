## V1.3.4 — 24/12/2026
- Recordatorio por WhatsApp una hora antes de cada cita confirmada, con la plantilla de Meta enviada por Atlas (línea 24020). Apagado hasta configurar `APPOINTMENT_REMINDER_ENABLED=true` y `APPOINTMENT_REMINDER_WEBHOOK_URL`; un solo envío por cita y no se envía si la negociación está cerrada.

## V1.3.3 — 21/12/2026
- Agenda: si el cliente nombra un día ya ofrecido («Lunes 21 a las 2:30pm», «Lunes 21 de diciembre») se le muestran sus horarios; antes se excluían y respondía «No encontré otros horarios» (caso Ramón, 1245602).
- Agenda: lee «1:30p.m» pegado, «3: 45pm» y el día con el número de la opción («Lunes 21 1»); un día sin cupos ya no borra la lista (caso Yaneth, 1245622).
- Prompt de referencia: la cita dura 1 hora.

## V1.3.0 — 11/12/2026
- RCH con los textos de Mercadeo: invitación «Listo [nombre], me gustaría que nos reuniéramos en una videollamada de 45 minutos…», viabilidad del 90% antes de la cuota, «Genial, ya casi terminamos ¿a cuántos años sacaste el crédito?» y confirmación «Vale [nombre], casi se me olvida decirte 🤦🏻‍♀️…».
- Citas RCH de 45 minutos (PNNC sigue en 30); el servicio de agenda acepta ambas duraciones.
- Los horarios siguen en 12 horas (9:00 a. m., 2:30 p. m.).

## V1.2.13 — 10/12/2026
- Línea de servicio: un «1» o «2» solo elige servicio cuando responde a la plantilla o al menú «¿Te interesa 1️⃣ … o 2️⃣ …?». El «2» con el que el cliente elige un horario ya no lo pasa a insolvencia ni le pregunta por sus deudas (caso 8275 del 06/12).
- Salud: el error de sincronización de descartes muestra su código real (por ejemplo `REJECTION_SYNC_FAILED:INVALID_BITRIX_DEAL`) para poder corregirlo.

## V1.2.12 — 09/12/2026
- Insolvencia: el monto mínimo pasa de 35 a 40 millones (40 o más aplica), igual que DalIA.

## V1.2.11 — 03/12/2026
- Agenda: si el cliente ya calificó y la IA anunció la agenda («Te comparto la agenda»), los horarios se abren aunque el cliente escriba después «Ok», «Hola» o una pregunta (una sola vez por anuncio, máximo 30 minutos; no si rechaza o si el flujo ya mostró horarios).
- RCH: «No sé» a los reportes negativos ya no bloquea los horarios; queda en DATOS POR CONFIRMAR para el asesor. Un «sí» confirmado sigue descartando.
- Reserva: si Bitrix tarda más de lo que Chatfuel espera, la confirmación se reenvía sola por el flujo, sin que el cliente escriba «continuar».
- Chat: se acepta un plazo aproximado con números claros («creo que a 20 llevo 3 años») y la hora con espacio («3 30 pm»).
- Insolvencia: mientras el bot espera «¿Ese valor incluye todas tus deudas…?», un monto bajo queda PENDIENTE y no pasa a NO APLICA.
- Bitrix: un resumen que solo cambia el motivo de atención o el nombre de WhatsApp actualiza el campo sin otro comentario; un nombre sin letras (solo emoji) ya no deja «contacto de WhatsApp: .».

## V1.2.10 — 02/12/2026
- Insolvencia: al día con todo pasa a NO APLICA; atraso de menos de 3 meses queda en seguimiento sin descartar (Entrenamiento Setter PNNC).

## V1.2.9 — 02/12/2026
- Insolvencia: el conector lee del chat monto, deudas en mora y entidades aunque la IA no guarde los atributos, para descartar y mover a NO APLICA.

## V1.2.8 — 02/12/2026
- Los horarios se muestran uno por renglón («1. 9:00 a. m.»), como en DalIA.

## V1.2.7 — 02/12/2026
- «¿Te comparto la agenda?» es una pregunta: la agenda se abre cuando el cliente acepta, no con cualquier respuesta.

## V1.2.6 — 02/12/2026
- La cita se vincula a la negociación abierta de Chatfuel con ese teléfono (CAMPAÑAS CHATFUEL, CHATFUEL PNNC o Gestión Setter Chatfuel; la más reciente) aunque no tenga el robot de registro.
- Un teléfono registrado en varias negociaciones usa la más reciente en lugar de quedar ambiguo.
- Una cita que ya pasó no impide abrir la agenda.

## V1.2.5 — 02/12/2026
- Lee descartes que el bot hizo y el conector no entendía: «No tengo ningún crédito hipotecario», «solo tengo crédito libre inversión», «necesito es un crédito», «crédito hipotecario con Credifamilia» y respuestas con emoji («Sii 🫠»).

## V1.2.4 — 02/12/2026
- Un descarte sin registro en el conector o con el teléfono en varias negociaciones se vincula a la única negociación abierta con ese teléfono en una etapa que se puede descartar. Si hay dos o más, no mueve ninguna.
- Los descartes que quedaron sin vincular se reintentan una vez.

## V1.2.3 — 02/12/2026
- Descarte también desde CHATFUEL PNNC y Gestión Setter Chatfuel (a NO APLICA CHATFUEL) y desde PROSPECTO REDES SOCIALES RCH del embudo RCH COMERCIAL (a su NO APLICA), con la ficha en el comentario. EN PROCESO, citas y DalIA no se tocan.
- Una corrección del cliente devuelve el lead a la etapa de donde salió.
- Los descartes que antes no se pudieron mover por etapa o embudo se reintentan una vez.

## V1.2.2 — 02/12/2026
- «¿Te es posible?» tras «aumentar tu cuota» se reconoce como la pregunta de la cuota; «Si dale», «Dale» o «Sí, puedo aumentar la cuota» ya no repiten la pregunta (caso Carlos Vargas).
- Tiempos en palabras y en cuotas («dos meses», «24 cuotas»), los dos tiempos en una respuesta («20 años y he pagado dos cuotas») y el dato antes de una pregunta del cliente («Dos meses, …¿se puede hoy?») abren la agenda en vez de volver a preguntar (caso Sandra).
- Si eligió «1» y acepta la insolvencia que le ofrece el asistente, la línea pasa a PNNC (caso Mariela).

## V1.2.1 — 01/12/2026
- La respuesta a la plantilla más reciente («1»/«2», «reducción», «insolvencia») decide `linea_interes`, aunque la IA haya capturado RCH del historial de un contacto que vuelve.

## V1.2.0 — 01/12/2026
- Insolvencia (PNNC) en Chatfuel con la agenda actual de 30 minutos, elegida por `linea_interes=PNNC`.
- Filtro PNNC: menos de 35 millones con entidades o sin mora de más de 3 meses no aplica; una sola deuda en mora, una sola entidad o mora menor a la mitad pasan a una persona; datos faltantes se preguntan.
- Ficha de insolvencia en Bitrix, confirmación de cita propia («ten a la mano el valor de tus deudas») y descarte en NO APLICA CHATFUEL.
- RCH sin cambios cuando el contacto no es PNNC.
- El lead se crea al detectar la intención de agendar, antes de abrir el flujo, para que la primera consulta de horarios no muestre «No pude verificar la agenda».
- Prompt combinado RCH + insolvencia v17 (4,585 caracteres).

## V1.1.2 — 01/12/2026
- Elegir horario con texto libre: «Hoy marte 1 de diciembre en la mañana 1 9,00 a, m» elige las 9:00 a. m. (caso Edinson).
- Días con error de escritura («marte», «jueve») y «hoy» filtran la lista sin contar error.
- «No puedo, estoy fuera» ofrece la próxima semana en vez de «No logré identificar el horario» (caso Nanis).
- Un «sí» suelto en la lista pide el número sin contar error ni pasar a asesor.
- Prompt corto v16c (4,428 caracteres): no vuelve a saludar ni reinicia el perfil tras un descarte (caso Patricia) y no descarta sin una respuesta explícita del cliente (caso Juan C.).

## V1.1.1 — 30/11/2026
- Prompt principal corto v16b (3,785 caracteres) publicado en «Instrucciones de IA» de Chatfuel.

## V1.1.0 — 30/11/2026
- Flujo RCH nuevo: tipo y banco desde la plantilla; convenio + reportes; plazo y tiempo pagando juntos; «cumple nuestros filtros iniciales» + cuota al final. Sin insolvencia ni porcentajes de viabilidad.
- «Te comparto la agenda» de la IA también abre la agenda (además de «Revisemos los horarios para tu cita»).
- La oferta de horarios invita a pedir un día de la próxima semana y consulta sus horarios reales de Bitrix (L-V, hasta 14 días).
- Confirmación con aviso del enlace de Zoom por el asesor, titulares, extracto en PDF y agradecimiento; se conserva la asesoría inicial gratuita.
- Prompt rch-questions v16: nuevo orden y textos, respuesta de costo con la asesoría inicial gratuita.

## V1.0.53 — 30/11/2026
- Arranca la agenda tras «Revisemos los horarios para tu cita» de la IA (casos Andrés, Héctor, Sergio y Ernesto).
- Ignora plantillas de recordatorio entre la invitación y la respuesta.
- Acepta «muy bien» y horas «9.0am» (caso Gualboni).
- Ventana de aceptación de 30 minutos y caché de perfiles sin cambios para acortar el recorrido.

# V1.0.46 - 2026-11-23

- Reconoce una negativa explícita dentro de mensajes de varias frases.
- Detiene los seguimientos de DalIA y Chatfuel después del rechazo, incluso
  si el cliente agradece o el bot responde posteriormente.
- Mantiene las respuestas financieras y los cambios de horario separados
  de la solicitud de detener el contacto.

# V1.0.41 - 2026-11-18

- Conserva el identificador de Wasapi y consulta el recibo del mensaje exacto.
- Separa aceptación, entrega pendiente, entrega confirmada y rechazo de Meta.
- Un 131049 queda en revisión y señala un mínimo de 24 horas antes de otro
  intento, sin programar reenvíos automáticos ni cambios de etapa.
- Cambia etapa y responsable inmediatamente tras confirmar la entrega de 72h.

# V1.0.40 - 2026-11-18

- Prepara seguimientos de 1, 24 y 72 horas para DalIA y Chatfuel, con persistencia,
  cancelacion por respuesta y reasignacion verificada al equipo.
- Conecta las respuestas rapidas para continuar sin modificar filtros financieros
  o detener el seguimiento, conservando citas y atencion humana.
- Integra el contrato de AtlasFlow y separa recepcion, aceptacion y entrega.
- Mantiene el programador apagado hasta completar la prueba de vinculacion.

# V1.0.35 - 2026-11-12

- Un teléfono con varias negociaciones permanece pendiente de revisión y deja de bloquear el ciclo de sincronización de otros contactos.
- Expone solo el número de contactos ambiguos en salud, sin teléfonos ni datos personales.
- Mantiene sin cambios las tres mejoras comerciales y la insolvencia pendiente.

# V1.0.34 - 2026-11-12

- Conserva los textos efectivamente verificados en Chatfuel: prompt menor a 5000 caracteres y captura menor a 450.
- Mantiene las mismas tres mejoras y la ruta de insolvencia pendiente.

# V1.0.33 - 2026-11-12

- Actualiza la pregunta de incremento mínimo y su interpretación en el conector.
- Prepara instrucciones y captura para convenio con el banco admitido y felicitación antes de ofrecer cita.
- Conserva los filtros, el consentimiento separado y la agenda propia de Bitrix.
- No activa una ruta de insolvencia ni modifica el motor de DalIA.

# V1.0.22 - 2026-11-09

- Sincroniza los descartes confirmados a NO APLICA CHATFUEL, también cuando el diálogo termina antes de ofrecer una cita.
- Conserva negociaciones con cita, reservas pendientes, teléfonos sin verificar y etapas de otros canales.
- Persiste los traslados pendientes y reintenta con espera progresiva; una corrección de los datos cancela el descarte pendiente.

# V1.0.16 - 2026-11-06

- Reconoce solicitudes coloquiales y preguntas sobre la capacidad de agendar, incluso con captura de intención pendiente.
- Acepta una jornada tras una invitación y explica los horarios reales cuando se pide atención nocturna.
- Refuerza que la agenda externa sí está disponible y evita negar el servicio o remitir al mismo canal.
- No reproduce mensajes antiguos al actualizar el enrutamiento; mantiene elección y confirmación antes de reservar.

# V1.0.15 - 2026-11-06

- Muestra «reducción de crédito hipotecario» en lugar de la sigla interna en mensajes de descarte, explicaciones y FAQ del cliente.
- Conserva las reglas de elegibilidad y la asignación interna de citas.

# V1.0.14 - 2026-11-06

- Usa «con un asesor» en invitaciones, coordinación, confirmaciones y FAQ del cliente.
- Conserva a Tatiana Chilito como única asesora habilitada internamente para nuevas citas.

# V1.0.13 - 2026-11-06

- Aplica la guía RCH aprobada: banco, reportes negativos, capacidad de aumentar cuota, plazo original y tiempo pagando.
- Clasifica APLICA, NO APLICA y PENDIENTE sin scoring numérico; exige más de cinco años restantes para nuevas reservas.
- Bloquea reservas descartadas o incompletas y ofrece el mensaje del motivo concreto sin inventar datos.
- Reconoce aceptación de asesoría virtual y actualiza el resumen de perfilamiento, instrucciones, capturas y FAQ.
- Conserva Tatiana como única asesora, duración de 30 minutos y citas anteriores; recuerda PDF completo y participación de titulares.

# V1.0.12 - 2026-11-06

- Limita las nuevas citas de Chatfuel a Tatiana Chilito mediante el grupo configurado en Railway.
- Si una opción anterior pertenecía a un asesor retirado, consulta horarios nuevos y pide otra elección y confirmación.
- Conserva las citas existentes y no habilita asesores adicionales como respaldo.

# V1.0.11 - 2026-11-05

- Guarda FECHA Y HORA ASESORIA (DEF) con el inicio de la cita confirmada en Bitrix.
- Verifica fecha, etapa y responsable; recupera fallos sin crear otra reserva.
- Conserva cambios manuales de fecha durante un reintento y compara zonas horarias por el instante real.

# V1.0.10 - 2026-11-05

- Integra la agenda de 30 minutos de V1.0.9 con el resumen y feedback.
- Conserva la vinculación por TELÉFONO CLIENTE (DEF) incorporada en V1.0.8.
- Guarda el feedback completo en RESUMEN DE LA NEGOCIACION (DEF) y verifica su escritura.
- Organiza el comentario del timeline con títulos en negrita, secciones y saltos de línea.
- Incluye datos, intereses, análisis, próximos pasos y pendientes sin inventar conclusiones.
- Deduplica comentarios y permite reintentar errores de guardado del resumen.

# V1.0.9 - 2026-11-05

- Ofrece y reserva nuevas llamadas de 30 minutos, respetando ocupación y horario de cierre.
- Conserva horarios separados y exige confirmación nueva para opciones antiguas de 10 minutos.
- Recupera reservas anteriores sin ampliar su duración ni duplicar eventos.
- Alinea los mensajes de agenda y la configuración de conversación con la nueva duración.

# V1.0.8 - 2026-11-05

- Vincula la negociación usando TELÉFONO CLIENTE (DEF) cuando esté informado.
- Conserva el teléfono del contacto como respaldo solo si ese campo está vacío.
- Rechaza valores inválidos sin asociar el número de otra persona.

# V1.0.7 - 2026-11-05

- Conserva la agenda independiente incorporada por Juan-David-A-C en V1.0.6.
- Actualiza responsable y etapa según el dueño verificado de la cita creada.
- Verifica ambos campos y recupera pendientes desde MySQL sin duplicar eventos.
- Respeta reasignaciones humanas y detiene reintentos ante eventos modificados.
- Retoma consultas pausadas automáticamente y vuelve a validar horarios vencidos.
- Recupera citas confirmadas después de vencer la sesión, sin generar otra reserva.

# V1.0.6 - 2026-11-05

- Integra perfiles y agenda en este servicio con Bitrix directo y MySQL propio.
- Elimina llamadas y credenciales obligatorias de la API externa AI-First-One.
- Conserva asesores, horarios, confirmación y vínculo de negociación a C370:EXECUTING.
- Persiste reservas pendientes antes de enviar y recupera respuestas perdidas sin duplicar eventos.
- Migra perfiles y citas existentes; protege reservas antiguas inciertas.
- Excluye la carpeta de referencia de Git, pruebas y construcción.

# V1.0.5 - 2026-11-05

- Reintenta hasta tres veces las consultas seguras ante fallos temporales, con un máximo de ocho segundos por consulta.
- Captura también los errores asíncronos del perfilamiento y de la consulta de horarios.
- Distingue una consulta fallida de una reserva que requiere verificación y conserva los datos para retomar.
- Mantiene la confirmación explícita, las claves de idempotencia y la protección ante reservas inciertas.
- Registra causas técnicas acotadas sin credenciales ni datos del cliente.

# V1.0.4 - 2026-11-05

- Busca en MySQL el teléfono antes de reservar y vincula su negociación al evento de calendario.
- Solicita `C370:EXECUTING` solo después de confirmar la cita; sin registro conserva el flujo anterior.
- Normaliza teléfonos colombianos y pide revisión si existen varias negociaciones para el mismo número.
- Fija el vínculo en los reintentos y conserva citas confirmadas si queda pendiente el cambio de etapa.
- Mantiene la recuperación de mensajes incorporada en V1.0.3.

# V1.0.1

- Ofrece horarios libres más separados dentro de la franja seleccionada.
- Integra la agenda y el registro de clientes en `Api_Chatfuel`.
- Conserva MySQL como servicio separado y mantiene `/registrar-cliente`.

# Historial de cambios

## 1.0.0 - 2026-11-04

- Endpoint GET/POST `/registrar-cliente?id=...` para registrar clientes desde Bitrix24.
- Consulta de negociación y contacto principal: nombres, apellidos y teléfono.
- Persistencia en MySQL con creación automática de la tabla `clientes` y actualización sin duplicados por ID de negociación.
- Validación de solicitudes, manejo de errores y token de webhook opcional.
- Configuración de despliegue Railway y verificación de MySQL en `/health`.
- Pruebas de API y persistencia; instrucciones y variables de ejemplo.
