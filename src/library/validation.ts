export function validate(file: File) {
  if (!/\.(pdf|pptx|docx|mp4|mov|webm)$/i.test(file.name))
    return "Unsupported file format.";
  if (!file.size || file.size > 25 * 1024 * 1024)
    return "Choose a non-empty file up to 25 MB.";
  return "";
}
