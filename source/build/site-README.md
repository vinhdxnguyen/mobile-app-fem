# FEM Sketch

A touch app for simple finite element analysis of 2D frames. Sketch members with a finger, add supports and loads, press Solve, and see the original shape together with the deformed one. Press Modes to see the natural frequencies and watch each vibration mode. A ready-made 3D model of a floating wind turbine platform can be turned, loaded and solved in the same way.

It is one web page with no server behind it. Sketches are kept on the device that drew them and are sent nowhere.

## Files

- `index.html`: the whole app.
- `sw.js`, `manifest.webmanifest`, `icon-180.png`, `icon-192.png`, `icon-512.png`: let a phone save the app and open it with no connection.

Keep all six files together at the top level of the repository.

## Put it on GitHub Pages

1. On GitHub, create a new repository. On a free account it has to be **Public** for GitHub Pages to work.
2. On the repository page, choose **Add file**, then **Upload files**. Add the six files above (and this README if you like) and commit them to the main branch.
3. Open **Settings**, then **Pages**. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick the **main** branch and the **/ (root)** folder, and press **Save**.
4. GitHub says publishing can take up to 10 minutes. The app is then at:

   `https://YOUR-USERNAME.github.io/REPOSITORY-NAME/`

To update the app later, upload the new files over the old ones. A phone that has saved the app loads the new version the next time it is opened with a connection.

## Who can open it

- The link above opens the running app, in any phone or computer browser. This is the link to give a colleague.
- The repository link (`github.com/YOUR-USERNAME/REPOSITORY-NAME`) shows only the list of files and this page, not the running app.
- A GitHub Pages site is public on the internet. Anyone who has the link can open the app, and a public repository can be found and read by anyone.
- Each person's sketches stay on their own phone. Nobody sees anyone else's.

## Save it on a phone and use it offline

- **iPhone or iPad:** open the link in Safari, tap **Share**, then **Add to Home Screen**. Open the app once from its new icon while you still have a connection.
- **Android:** open the link in Chrome, open the menu, then **Install app** or **Add to Home screen**.

In the app, the menu has a box called **Use it offline** that says whether a copy has been saved on that device.

Status: the saving logic was checked in an automated test, but the app has not yet been opened on a real phone, so treat offline use as untested until you have tried it once in flight mode.

## How to use it

1. **Draw:** drag a finger to draw a member. The app offers to straighten a rough line, fit a rough circle or arc, or square up a shape with straight sides. Ends snap to the grid and to nearby ends and members. Two fingers zoom and move the view.
2. **Support:** pick a type, then tap a point on the structure. *Fixed (pin)* holds the point but lets it rotate. *Clamp* also stops rotation. *Roller* holds it vertically only, *Side roller* horizontally only.
3. **Load:** tap a point for a point load (kN) or a moment (kN·m). Choose *Surface*, then tap a member, for a load spread evenly along it (kN/m). Tap the same member again to flip a load that acts square to it.
4. **Solve:** shows the original shape in grey and the deformed shape in colour, the largest displacement, and the support reactions under **Details**. Tap the deformed shape to read the displacement at that point.
5. **Modes:** shows up to 20 of the lowest natural frequencies (fewer for a large sketch, and the app says so) and each vibration mode moving over the original shape. The arrows step through the modes, **size** makes the movement larger or smaller, **Pause** holds it at full swing, and **All modes** lists frequency, period, peak and modal mass. The color bar runs from 0 to the peak: the largest movement of the shape once it is scaled to unit modal mass, in 1/√kg. Modal mass is 1/peak², given as a share of the total mass. It needs supports only if you want them: a sketch with no supports gives the modes of the structure floating free. Loads are ignored. A frequency marked ≈ could not be worked out exactly, and the app says why.

Undo, redo, three examples and the material settings are in the top bar and the menu.

## The 3D floater

The app also holds a ready-made 3D model: a coarse beam model of the UMaine VolturnUS-S semi-submersible, the reference floater for the IEA 15 MW wind turbine. Tap **3D** in the top bar, or open the link with `#floater` at its end. **2D sketch** goes back to the sketch, which is kept as it was.

- **View:** drag with one finger to turn the model. Two fingers move and zoom it. **Beam model** shows the lines and joints that the calculation uses.
- **Support** and **Load:** pick a type, then tap a joint on the model. The supports are *Fixed (pin)*, *Clamp*, *Roller*, *Sideways hold* and *Water spring*. The loads are a force (MN), a moment (MN·m) and a line load along a member (kN/m), each along X, Y or Z, and the weight of the steel.
- **Solve:** shows the original shape in grey and the deformed shape in colour. **Details** lists the member forces and stresses, the support reactions and how far the hull moved as a whole.
- **Modes:** shows the 20 lowest vibration modes of the steel hull hanging free in air, with no water around it. The color scale runs to the same peak value as in 2D, and the list can be tapped to pick a mode.
- **Cases and values:** three ready-made cases (rotor thrust while afloat, dry on keel blocks, and no supports or loads), the wall thicknesses and steel values, and a list that says which values are published and which are assumed.

The model is four columns, three pontoons and three struts, each a line of beam elements with bending, shear, axial and twisting stiffness. Inside a column, the ends of the pontoons and struts are tied to the column axis by rigid links. The outer shape comes from the published definition of the floater (NREL report TP-5000-76773). That report gives no plate thicknesses, so the 50 mm hull wall and the 25 mm strut wall are assumed values, and both can be changed in the app.

It shows how the hull works as a frame: which members carry a load, how the forces split between pontoons and struts, and how much the whole hull bends. It cannot show plate stresses, stiffeners, joint details, buckling of plates, wave loads, ballast or motions in waves, and the tilt on the water springs is rough.

## What the 2D model assumes

- Every line, arc and circle is a beam that can stretch and bend (a 2D frame). Curves are made of short straight pieces. Pieces are joined rigidly wherever they touch or cross.
- One material and one cross-section for all members. The default is steel, E = 210 GPa, with a section like an IPE 200 (A = 28.5 cm², I = 1943 cm⁴). The menu has a few other presets and takes your own values. Density is 7850 kg/m³ for steel and is used only by Modes.
- Lengths in metres, loads in kN, kN/m and kN·m, displacements in mm.
- Small displacements and elastic material. Shear deformation, buckling and self-weight are not included.
- The deformed shape is drawn enlarged so it can be seen. The scale is shown and can be changed.
- Vibration modes count only the members' own mass (density times area), spread along each member. They move in the plane of the sketch only. Slender-beam theory is used, with no shear deformation or rotary inertia, so short, deep members and the higher modes come out too high; the list marks such modes with * (likely more than 3 % too high) or ** (more than 20 %). A mode has no size of its own: the drawn swing is for looking at its shape, and the peak on the color bar belongs to unit modal mass and is not a deflection.

It is a sketching and learning tool. Check anything that matters with your usual design software.
