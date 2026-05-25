export async function validateExamLink(url) {
  if (!url || !/^https?:\/\//i.test(url)) {
    return { ok: false, status: 0, reason: "Exam URL is missing or invalid." }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)

  try {
    let response = await fetch(url, { method: "HEAD", signal: controller.signal })
    if (response.status === 405) {
      response = await fetch(url, { method: "GET", signal: controller.signal })
    }

    const ok = response.status >= 200 && response.status < 400
    return {
      ok,
      status: response.status,
      reason: ok ? "" : "Exam URL did not return a success status.",
    }
  } catch (error) {
    return {
      ok: false,
      status: 0,
      reason: error instanceof Error ? error.message : "Exam URL check failed.",
    }
  } finally {
    clearTimeout(timer)
  }
}
