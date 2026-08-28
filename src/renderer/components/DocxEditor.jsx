import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import Placeholder from "@tiptap/extension-placeholder";

// 应用内富文本编辑（内容级 WYSIWYG）：mammoth 载入 HTML → tiptap 编辑 → html-docx-js 存回 .docx
export default function DocxEditor({ html, onSave, onCancel }) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({ placeholder: "开始编辑正文…" }),
    ],
    content: html || "",
    editorProps: { attributes: { class: "tiptap" } },
  });
  if (!editor) return null;

  const btn = (active) => `tb${active ? " on" : ""}`;
  const set = (cmd) => cmd;

  return (
    <div className="docx-editor">
      <div className="editor-toolbar">
        <button className={btn(editor.isActive("bold"))} onClick={() => editor.chain().focus().toggleBold().run()} title="加粗"><b>B</b></button>
        <button className={btn(editor.isActive("italic"))} onClick={() => editor.chain().focus().toggleItalic().run()} title="斜体"><i>I</i></button>
        <button className={btn(editor.isActive("heading", { level: 1 }))} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} title="标题1">H1</button>
        <button className={btn(editor.isActive("heading", { level: 2 }))} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} title="标题2">H2</button>
        <button className={btn(editor.isActive("bulletList"))} onClick={() => editor.chain().focus().toggleBulletList().run()} title="列表">•</button>
        <button className={btn(editor.isActive("orderedList"))} onClick={() => editor.chain().focus().toggleOrderedList().run()} title="序号">1.</button>
        <button className="tb" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} title="表格">▦</button>
        <span className="spacer" />
        <button className="tb cancel" onClick={onCancel}>取消</button>
        <button className="tb save" onClick={() => onSave(editor.getHTML())}>保存 .docx</button>
      </div>
      <EditorContent editor={editor} className="editor-body" />
    </div>
  );
}
