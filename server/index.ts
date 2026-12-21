import { createApp } from './app.ts'
const app = await createApp()
const port = Number(process.env.PORT || 3000)
app.server.listen(port, () => console.log('Krikbuzz Live at http://localhost:' + port))
process.once('SIGTERM', app.close)
process.once('SIGINT', app.close)
