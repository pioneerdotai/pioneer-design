import { expect, test } from 'bun:test'
import { remoteFig } from '../src/server/remote-fig'

test('FIG import only accepts public HTTPS host names without credentials or custom ports', async () => {
  for (const address of [
    'file:///tmp/example.fig', 'http://example.org/file.fig', 'https://user:secret@example.org/file.fig',
    'https://example.org:8443/file.fig', 'https://localhost/file.fig', 'https://127.1/file.fig',
    'https://[::1]/file.fig', 'https://[::ffff:127.0.0.1]/file.fig', 'https://169.254.169.254/file.fig',
  ]) await expect(remoteFig(address)).rejects.toMatchObject({ status: 400 })
})
