# Api_Chatfuel — V1.2.10

V1.2.0 agrega la línea de insolvencia (PNNC) con la misma agenda de 30 minutos: el prompt combinado guarda `linea_interes=PNNC` y los datos `pnnc_*`, el conector aplica el filtro de insolvencia (35 millones con entidades, 2 o más deudas con más de 3 meses de mora, 2 o más entidades y mora de al menos la mitad), pasa a una persona los casos en duda y envía a Bitrix la ficha de insolvencia. También crea el lead antes de abrir la agenda para que la primera consulta no supere el límite de Chatfuel.

V1.1.2 corrige la elección de horario en Chatfuel (horas escritas con coma, días con errores de escritura, «no puedo» y «sí» sueltos) tras los chats reales del 1/12/2026. V1.1.1 guardó el prompt corto v16b.

V1.1.0 aplica el flujo RCH del 30/11/2026. La plantilla de bienvenida (la crea el equipo en Chatfuel) ya pregunta tipo de crédito y banco. Después siguen el convenio y los reportes en un mensaje, el plazo y el tiempo pagando en una sola pregunta y, con más de cinco años por pagar, «cumple nuestros filtros iniciales» junto con la pregunta de aumentar mínimamente la cuota. Con el sí, la IA invita a la videollamada con «Te comparto la agenda», que también abre la agenda. La oferta de horarios invita a pedir un día de la próxima semana: el conector consulta los horarios reales de Bitrix de ese día (lunes a viernes, hasta 14 días) sin inventar ni reservar. La confirmación anuncia que el asesor compartirá el enlace de Zoom, pide el extracto en PDF y agradece. El prompt versionado en config/chatfuel/rch-questions.json (v16) se publica aparte en Chatfuel: desplegar este servicio no lo cambia.

V1.0.53 arranca la agenda cuando la IA responde «Revisemos los horarios para tu cita», también si el sí trae un día o condición («Si para el miércoles») o si un recordatorio quedó entre la invitación y la respuesta. Acepta «muy bien», entiende horas como «9.0am», amplía a 30 minutos la ventana para ver la aceptación y evita releer contactos sin cambios, para que el recorrido no tarde tanto. Registra los recorridos de más de un minuto.

V1.0.52 agenda en un paso: al aceptar la cita ofrece en texto hasta ocho
horarios reales, primero de las próximas 48 horas, agrupados por día y por
mañana/tarde, siempre en formato de 12 horas («2:00 p. m.»). Si no hay espacio
en 48 horas muestra los siguientes disponibles. No vuelve a pedir nombre
(lo toma del CRM), ciudad ni si el crédito está vigente cuando el perfil ya
aplica. Reconoce días escritos como «Jueves 26», pide confirmar antes de
reservar y, si no entiende dos veces, pasa a un asesor en lugar de repetir la
pregunta. La confirmación final es un solo mensaje sin variables vacías. Los
estados de conversación anteriores (franja → día → hora) siguen reanudándose.

V1.0.51 conserva el banco cuando un segundo mensaje aclara el producto y
recupera las respuestas numéricas a preguntas de confirmación del plazo y
tiempo pagando. Las llamadas de envío a AtlasFlow esperan hasta treinta
segundos para no perder recibos que lleguen después de diez segundos;
conserva la prohibición de repetir envíos inciertos.

V1.0.50 conserva la propiedad de conversaciones asignadas a otra aplicación:
el observador las omite, sin convertirlas en una asignación humana ni intentar
iniciar flujos o modificar sus atributos.

V1.0.49 detiene recordatorios cuando el bot ya comunicó un cierre por alcance,
sin convertir el texto del bot en datos financieros del cliente. Una pregunta
posterior de perfilamiento vuelve a evaluar el estado de la conversación.

V1.0.48 omite en el observador las negociaciones trasladadas a otro embudo,
verificando su ID y teléfono en Bitrix. Conserva las protecciones de agenda
y no modifica el embudo ni la atención comercial.

V1.0.47 reconoce fechas y horas escritas al pedir agenda, sin reservar hasta
la confirmación. Una conversación que falla no impide procesar las demás;
la sincronización conserva el error y permite reintentar ese contacto.
Los seguimientos revisan los descartes explícitos del historial, envían de
08:30 a 17:00 en Colombia y concilian recibos tardíos sin repetir mensajes.

V1.0.45 distingue la asignación automática de Wasapi de una atención humana y
espera la bienvenida entregada antes de exigir una conversación nativa.

V1.0.44 actualiza la identificación de salud de la versión de seguimientos.

V1.0.43 permite seguir conversaciones que contestaron filtros y quedaron a
medias. Con `FOLLOWUPS_INACTIVITY_ENABLED=true`, una nueva respuesta invalida
los pendientes y los plazos de 1, 24 y 72 horas comienzan desde la siguiente
pregunta entregada del bot. Consulta el historial nativo de Chatfuel cuando
Wasapi no refleja las respuestas. Conserva bajas, citas, atención humana,
evidencia de envíos e idempotencia. La activación y su fecha se configuran por
separado; publicar código no activa envíos. Ver docs/SEGUIMIENTOS.md.

V1.0.42 reconoce preguntas como «qué agenda tienen disponible» y abre la
consulta sin crear una reserva. Una aceptación reciente de la invitación se
retoma tras diez segundos si Fuely no responde; el observador programa una
comprobación sin exigir otro mensaje del cliente. Verifica la asignación
actual y conserva las protecciones de atención humana, reservas, negativas,
mensajes antiguos e idempotencia. La disponibilidad se revalida al confirmar;
un bloqueo añadido después de ofrecer horarios impide reservar ese intervalo.

V1.0.41 consulta el recibo exacto de Wasapi después de cada recordatorio.
Un rechazo asíncrono como 131049 queda en revisión, sin reenvío automático ni
traslado de etapa. El recordatorio de 72 horas mueve etapa y responsable en
cuanto se confirma su entrega; la aceptación HTTP no basta. Los envíos a
clientes permanecen pausados hasta completar la validación.

V1.0.39 destaca en la confirmación final el recordatorio de tener a la mano el
extracto más reciente del crédito hipotecario. También lo muestra al consultar
una cita ya confirmada, incluso al recuperar el estado vencido. Conserva las
indicaciones de preparación existentes sobre PDF completo, canal autorizado y
titulares; el documento no se exige para consultar horarios ni confirmar la
reserva y no se solicita enviarlo por este chat.

V1.0.38 alterna nuevas reservas entre las asesoras habilitadas usando la última
asignación persistida, aunque las citas sean para días distintos. Consulta ambos
calendarios y usa el otro cuando el turno no tiene libre el intervalo completo.
Consultar horarios o repetir una confirmación no consume turno. Un bloqueo global
serializa las reservas concurrentes entre fechas; cada servicio conserva su propia
rotación y persistencia. Se mantienen festivos, idempotencia y reservas previas.

V1.0.37 excluye festivos colombianos al ofrecer días y horarios y al reservar,
incluso si Bitrix no tiene cargada una lista de festivos. Respeta además los
cierres adicionales de `calendar.settings.get`; un fallo de lectura impide
ofrecer o reservar nuevos horarios. Las reservas anteriores conservan su
confirmación e idempotencia para poder revisarlas sin duplicarlas.
El calendario nacional aplica la Ley 51 de 1983 y el nuevo festivo de la Ley
2578 de 2026. Las pruebas cubren el 16 de noviembre de 2026 y el 15 de noviembre de 2027.

V1.0.36 acepta fechas escritas con o sin «de», comas y formato día/mes/año,
siempre dentro de los días ofrecidos. Permite volver a consultar la agenda tras
cancelar, sin reutilizar una selección ni crear reservas automáticamente.
Recupera correcciones explícitas del plazo original y permite restaurar un
descarte cuando hay constancia de que lo hizo esta automatización, el perfil ya
es elegible y la negociación sigue intacta, sin citas ni cambios manuales.
Rechaza teléfonos colombianos incompletos antes de registrar o reservar.

Servicio propio de Chatfuel con **MySQL y conexión directa a Bitrix24**.
El registro, perfiles, disponibilidad, reservas y cambios de etapa se resuelven
en este proyecto. No necesita la API, base de datos ni carpeta de AI-First-One.

```text
WhatsApp → Chatfuel → Api_Chatfuel → Bitrix24
                          ↓
                        MySQL
```

## Funciones

- La IA conserva los cinco filtros de la guía RCH con la redacción aprobada el 12 de noviembre de 2026: propuesta de incremento mínimo, convenio con banco admitido y felicitación antes de invitar a agendar. La ruta de insolvencia sigue pendiente.
- Recupera aceptaciones repetidas después de «revisemos los horarios» cuando existe una invitación aceptada. Informa la fecha de una cita registrada, incluso si venció el estado conversacional; si ya pasó, pregunta antes de preparar una nueva. Las futuras o inciertas siguen protegidas.
- Una negociación verificada como eliminada en Bitrix conserva su referencia histórica y deja de bloquear el perfil o los horarios. Las nuevas citas no se vinculan a ese ID inexistente; los errores de permisos y los teléfonos ambiguos mantienen sus protecciones.
- Reconoce peticiones de consultar horarios como «me gustaría ver otro horario», «quiero otra cita» y «revisemos otros horarios» para retomar la agenda. Ver opciones no confirma una reserva; las negativas y condiciones no se toman como aceptación.
- Acepta afirmaciones como «sí, me gustaría», «de acuerdo», «me parece bien», «dale» y «listo» al responder a una invitación de cita. Un sí a una pregunta financiera no acepta agenda.
- Recupera respuestas como «sí podría», correcciones consecutivas y el banco actual de campaña sin sustituirlas por cortesías. Retoma la agenda aceptada cuando se aclara un filtro pendiente.
- Rechaza entidades/productos excluidos, reportes negativos, falta de capacidad y cinco años o menos restantes.
- Conserva PENDIENTE para datos desconocidos; pide únicamente el filtro faltante y bloquea horarios y reservas hasta confirmar APLICA.
- Mueve los descartes determinísticos a `NO APLICA CHATFUEL` (`C370:UC_ELJQDE`), incluso si no se solicita una cita.
- Verifica teléfono, embudo y etapa de origen; conserva citas y cambios manuales. Persiste fallos y los reintenta sin enviar mensajes.
- Recupera las últimas respuestas explícitas sobre tiempos antes de agendar y sustituye capturas antiguas.
- Sincroniza también los descartes explícitos de la conversación aunque la captura automática esté incompleta, incluidos libranza y producto no hipotecario. No usa mensajes del bot como evidencia.
- Los resúmenes identifican Chatfuel y distinguen descarte, perfilamiento, atención humana y solicitud de agenda; un descarte no se presenta como una cita pendiente. Las cortesías no duplican la sincronización del mismo perfil descartado.
- Conserva el texto original en MySQL y envía a Bitrix una representación compatible sin emojis de cuatro bytes, para evitar resúmenes truncados. La actualización de NO APLICA se ejecuta independientemente del campo resumen.

- `/registrar-cliente?id=...` consulta la negociación y guarda su contacto en MySQL.
- Conserva el consentimiento, franja, dos días y hasta tres horarios separados. Acepta horas con dos puntos o punto, como `16:30`, `16.30` y `4.30 p. m.`, y pide confirmación antes de reservar.
- Consulta `calendar.accessibility.get` y reparte llamadas de treinta minutos según disponibilidad y carga.
- Busca la negociación por teléfono completo en `clientes` antes de reservar.
- Crea el evento con `calendar.event.add` y `crm_fields: ["D_ID"]` si encuentra una coincidencia.
- El resumen y comentario de Bitrix incluyen RESUMEN DE LA CITA: estado, fecha, hora de Colombia, duración, modalidad, asesor y evento. Tras confirmar, el observador actualiza ese feedback en su siguiente ciclo (cada 30 segundos), con reintentos persistidos y sin crear otra cita. Los cambios posteriores del perfil conservan la sección de la reserva. Para una cita vinculada, el feedback sigue su negociación original aunque cambie de embudo: verifica ID y teléfono y actualiza solo resumen y comentario, respetando etapa y responsable.\n- Guarda la cita confirmada antes de mover la negociación a `C370:EXECUTING`.
- Verifica el evento creado y actualiza etapa, responsable y fecha de asesoría juntos, con el dueño y horario reales del calendario.
- Persiste fallos de sincronización y reintenta cada 30 segundos, sin volver a crear citas.
- Retoma consultas pausadas: conserva datos y franja y vuelve a verificar horarios vencidos antes de reservar.
- Sin registro del teléfono, reserva sin vincular ni cambiar negociaciones.
- Antes de procesar una confirmación, sustituye el aviso de respaldo del flujo por una verificación en curso: si Chatfuel agota su espera, el cliente puede consultar el resultado con «continuar» sin elegir otro horario.
- Persiste la reserva pendiente antes de llamar a Bitrix; recupera respuestas perdidas sin crear otro evento.
- Conserva la atención por IA, transferencias a humanos y recuperación de mensajes sin asignar.

El perfil y resumen se guardan localmente. Una negociación registrada recibe el
feedback completo en `UF_CRM_1646852109830` (RESUMEN DE LA NEGOCIACION (DEF)) y un
comentario en el timeline con títulos en negrita, saltos de línea y secciones.
Incluye hechos recopilados, intereses, contexto, análisis, próximos pasos y datos
por confirmar; se basa en las respuestas registradas y no inventa objeciones ni resultados.
Se comprueba la escritura del resumen y se deduplican comentarios idénticos.
No se modifican las preguntas ni el scoring
del motor original; el nuevo scoring de 0 a 100 sigue fuera de alcance.

## Ejecutar

Node.js 24 o superior y MySQL. Copiar `.env.example` a `.env` y completar valores.

```powershell
npm ci
npm run check
npm test
npm start
```

Las tablas se crean al arrancar de forma idempotente; no se elimina `clientes`.
Para probar persistencia y concurrencia, definir `TEST_MYSQL_URL` con una instancia
**de prueba** y ejecutar `npm test`. Se crean bases aleatorias y se eliminan al terminar.
La suite simula Bitrix y Chatfuel: no crea citas ni envía WhatsApp reales.

## Variables

| Variable | Uso |
| --- | --- |
| `MYSQL_URL` | MySQL propio |
| `BITRIX_WEBHOOK_URL` | Webhook del portal con permisos CRM |
| `BITRIX_CALENDAR_WEBHOOK_URL` | Webhook del mismo portal con permisos calendar; opcional si el anterior ya los tiene |
| `APPOINTMENT_ADVISORS_JSON` | Lista de `{id, name, bitrixUserId}`; conservar IDs durante la migración |
| `CHATFUEL_BOT_ID` | Bot atendido |
| `CHATFUEL_API_TOKEN` | Credencial propia de Chatfuel |
| `CHATFUEL_BOOKING_SECRET` | Secreto de al menos 32 caracteres para HTTP y estados firmados |
| `CHATFUEL_BOOKING_FLOW_ID` | Flujo existente de agenda |
| `HANDOFF_SYNC_ENABLED` | Activa el observador |
| `INCOMING_RECOVERY_ENABLED` | Recupera mensajes pendientes cuando la plataforma lo permite |
| `APPOINTMENT_SAME_DAY_CUTOFF_HOUR` | Corte para ofrecer el mismo día; 12 por defecto |
| `REGISTRAR_CLIENTE_TOKEN` | Protección opcional del registro |
| `PORT` | Puerto HTTP; 3000 por defecto |

No hay variables obligatorias de otro CRM. Los atributos históricos `crm_30x_`
se conservan por compatibilidad con Chatfuel; ahora se resuelven en nuestro MySQL.

## Rutas y datos

| Método | Ruta | Autenticación |
| --- | --- | --- |
| GET | `/health` | Pública; estado y versión, sin datos personales |
| GET / POST | `/registrar-cliente?id=123` | Token opcional del registro |
| POST | `/booking` | `Bearer CHATFUEL_BOOKING_SECRET` |
| POST | `/sync-handoffs` | `Bearer CHATFUEL_BOOKING_SECRET` |

`/booking` conserva `{contactId, operation: "start" | "step"}` y su respuesta.
El calendario se llama dentro del proceso, sin una segunda API.
Tablas: `clientes`, `chatfuel_perfiles`, `chatfuel_citas`, `chatfuel_comentarios`.
Una cita incierta bloquea su intervalo hasta verificarse.

## Publicación

GitHub: `Proyecta-SAS/Api_Chatfuel`, rama `main`; cada colaborador usa su propia cuenta.
Servicio: https://apichatfuel-production.up.railway.app

Después del push, `/health` debe indicar `version: "1.0.42"` y
`calendar.independent: true`. La carpeta temporal `AI-First-One/` está excluida
de Git y Docker y se puede eliminar: no forma parte del arranque ni de las pruebas.

Ver [migración](docs/MIGRACION.md), [Railway](docs/RAILWAY.md),
[vinculación](docs/VINCULACION-CITAS.md) y [pruebas WhatsApp](docs/PRUEBAS.md).

## Seguimientos de leads sin respuesta

Preparación de recordatorios a 1, 24 y 72 horas para DalIA y Chatfuel, con cola
MySQL, cancelación por respuesta, botones para continuar o detener y gestión
humana al cierre. Desactivados por defecto; requieren las plantillas aprobadas,
la vinculación de los botones y los webhooks de sus automatizaciones.
Ver [seguimientos](docs/SEGUIMIENTOS.md).
