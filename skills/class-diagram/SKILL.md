---
name: class-diagram
description: Draw a class diagram. Use for classes, interfaces, inheritance and object models.
---

# A class diagram
Use create_schema with a type on every card. 4 to 8 classes.
- Name classes in the singular, as in code: "EmailChannel", "Order". No table names, no uuid or PK.
- Start with what the rest agrees on: the interface or abstract class, with the methods its children share.
- fields are "- name: type". methods are "+ send(message)" and go in methods.
- inherits and implements point from the child to the parent: from EmailChannel to Channel. has is for parts it owns, uses for what it only calls.
- Something has to use the hierarchy: show the class that calls it, such as Notifier has Channel.
- One colour for classes, purple for the interface or abstract class.

Example, "a system that sends email and SMS": Notifier has Channel. Channel is an interface with + send(message). EmailChannel and SmsChannel implement Channel, each with its own field.
