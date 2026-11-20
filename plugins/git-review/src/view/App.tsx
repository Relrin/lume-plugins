import { PatchDiff } from "@pierre/diffs/react";

const PATCH = `diff --git a/src/main.rs b/src/main.rs
index 1111111..2222222 100644
--- a/src/main.rs
+++ b/src/main.rs
@@ -1,5 +1,6 @@
 fn main() {
-    println!("hello");
+    let name = "world";
+    println!("hello {name}");
 }
 
 // end
`;

export function App() {
  return <PatchDiff patch={PATCH} options={{ diffStyle: "unified" }} />;
}
