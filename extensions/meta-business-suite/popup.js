document.getElementById("copyDot")?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(".");
    const status = document.getElementById("status");
    if (status) status.textContent = "✅ ডট (.) কপি হয়েছে — চ্যাটে পেস্ট করে সেন্ড করুন!";
  } catch {
    const status = document.getElementById("status");
    if (status) status.textContent = "কপি করতে ব্যর্থ হয়েছে — সরাসরি . লিখুন।";
  }
});
