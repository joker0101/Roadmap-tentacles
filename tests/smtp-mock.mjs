// Минимальный SMTP-сервер для тестов: принимает письма и отвечает кодами 250.
// Запуск: node tests/smtp-mock.mjs [порт]   (по умолчанию 2526)
import { createServer } from 'node:net';

const port = Number(process.argv[2] || 2526);
let accepted = 0;

const server = createServer((socket) => {
  socket.setEncoding('utf8');
  let buffer = '';
  let collecting = false;
  const write = (line) => socket.write(`${line}\r\n`);

  write('220 mock.localhost ESMTP ready');

  socket.on('data', (chunk) => {
    buffer += chunk;
    for (;;) {
      if (collecting) {
        const end = buffer.indexOf('\r\n.\r\n');
        if (end === -1) return;
        buffer = buffer.slice(end + 5);
        collecting = false;
        accepted += 1;
        write('250 2.0.0 Ok: queued as MOCK');
        continue;
      }
      const nl = buffer.indexOf('\r\n');
      if (nl === -1) return;
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 2);
      const up = line.toUpperCase();
      if (up.startsWith('EHLO')) {
        socket.write('250-mock.localhost\r\n250-8BITMIME\r\n250 SIZE 10240000\r\n');
      } else if (up.startsWith('HELO')) write('250 mock.localhost');
      else if (up.startsWith('MAIL FROM') || up.startsWith('RCPT TO')) write('250 2.1.0 Ok');
      else if (up.startsWith('DATA')) { collecting = true; write('354 End data with <CR><LF>.<CR><LF>'); }
      else if (up.startsWith('RSET') || up.startsWith('NOOP')) write('250 2.0.0 Ok');
      else if (up.startsWith('AUTH')) write('235 2.7.0 Authentication successful');
      else if (up.startsWith('QUIT')) { write('221 2.0.0 Bye'); socket.end(); }
      else write('250 2.0.0 Ok');
    }
  });
  socket.on('error', () => { /* клиент отключился */ });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`mock SMTP listening on 127.0.0.1:${port}`);
});
setInterval(() => { if (accepted) console.log(`mock SMTP: принято писем — ${accepted}`); }, 5000).unref();
