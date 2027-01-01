// All queries take bound parameters. Both runtimes expose the same issuer-scoped operations.
export function portal(sql, clock, reject) {
  const day = () => Math.floor(clock() / 86400)
  return {
    async contact(body, recipient) {
      if (!recipient) reject(503, 'The inbox is unavailable until an issuer is configured.')
      const { name, email, message } = body
      if (
        [name, email, message].some((v) => typeof v !== 'string') ||
        !name.trim() ||
        name.length > 80 ||
        /[\x00-\x1f]/.test(name) ||
        email.length > 254 ||
        !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ||
        !message.trim() ||
        message.length > 1500 ||
        new TextEncoder().encode(message).length > 3000 ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(message)
      )
        reject(400, 'Enter your name, a valid email and a message of up to 1,500 characters.')
      await sql.run(
        'INSERT INTO inquiries(recipient,sender,email,message,createdAt) VALUES (?,?,?,?,?)',
        recipient,
        name.trim(),
        email,
        message.trim(),
        clock(),
      )
      return { saved: true }
    },
    async messages(recipient, offset) {
      const rows = await sql.all(
        'SELECT id,sender,email,message,createdAt,resolvedAt FROM inquiries WHERE recipient=? ORDER BY id DESC LIMIT 11 OFFSET ?',
        recipient,
        offset,
      )
      return { rows: rows.slice(0, 10), more: rows.length > 10 }
    },
    async resolve(recipient, { id, resolved }) {
      if (!Number.isSafeInteger(id) || id < 1 || typeof resolved !== 'boolean')
        reject(400, 'Invalid message update.')
      const changes = await sql.run(
        'UPDATE inquiries SET resolvedAt=? WHERE id=? AND recipient=?',
        resolved ? clock() : 0,
        id,
        recipient,
      )
      if (!changes) reject(404, 'Message not found.')
      return { resolved }
    },
    async track(issuer) {
      if (issuer)
        await sql.run(
          'INSERT INTO lookup_totals (issuer,day,checks) VALUES (?,?,1) ON CONFLICT(issuer,day) DO UPDATE SET checks=checks+1',
          issuer,
          day(),
        )
    },
    async overview(issuer, totals) {
      const [mail] = await sql.all(
        'SELECT COUNT(*) AS pending FROM inquiries WHERE recipient=? AND resolvedAt=0',
        issuer,
      )
      const [lookups] = await sql.all(
        'SELECT COALESCE(SUM(checks),0) AS checks FROM lookup_totals WHERE issuer=? AND day BETWEEN ? AND ?',
        issuer,
        day() - 6,
        day(),
      )
      return { ...totals, pending: mail.pending, checks: lookups.checks }
    },
  }
}
